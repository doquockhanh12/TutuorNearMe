import json
import logging
from datetime import UTC
from functools import wraps
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.core.exceptions import RequestDataTooBig, ValidationError
from django.core.validators import validate_email
from django.db import DatabaseError, transaction
from django.db.models import OuterRef, Q, Subquery
from django.http import FileResponse, JsonResponse
from django.shortcuts import render
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_safe

from . import uploads
from .models import Attachment, Conversation, Message

PAGE_SIZE = 50
MAX_BODY_LENGTH = 4000
logger = logging.getLogger(__name__)


def error(message, status):
    return JsonResponse({"error": message}, status=status)


def session_api(*methods):
    def decorator(view):
        @never_cache
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            if not request.user.is_authenticated:
                return error("Vui lòng đăng nhập để tiếp tục.", 401)
            if request.method not in methods:
                response = error("Phương thức yêu cầu không được hỗ trợ.", 405)
                response["Allow"] = ", ".join(methods)
                return response
            return view(request, *args, **kwargs)

        return wrapped

    return decorator


def member_filter(user):
    return Q(participant_one=user) | Q(participant_two=user)


def conversation_list(user):
    latest_message = Message.objects.filter(conversation_id=OuterRef("pk")).order_by("-pk")
    return (
        Conversation.objects.filter(member_filter(user))
        .select_related("participant_one", "participant_two")
        .annotate(last_body=Subquery(latest_message.values("body")[:1]))
    )


def timestamp(value):
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def conversation_data(conversation, user):
    recipient = (
        conversation.participant_two
        if conversation.participant_one_id == user.pk
        else conversation.participant_one
    )
    preview = conversation.last_body
    if preview == "":
        preview = "Đã gửi tệp đính kèm"
    return {
        "id": conversation.pk,
        "recipient": recipient.email,
        "preview": (preview or "")[:160],
        "updated_at": timestamp(conversation.updated_at),
    }


def message_data(message, user):
    return {
        "id": message.pk,
        "body": message.body,
        "sender": message.sender.email,
        "is_mine": message.sender_id == user.pk,
        "created_at": timestamp(message.created_at),
        "attachments": [
            {
                "id": item.pk,
                "name": item.name,
                "size": item.size,
                "kind": item.kind,
                "url": reverse("chat:attachment-download", args=[item.pk]),
                "preview_url": (
                    reverse("chat:attachment-preview", args=[item.pk])
                    if item.kind == Attachment.Kind.IMAGE
                    else None
                ),
            }
            for item in message.attachments.all()
        ],
    }


@login_required
@require_safe
@never_cache
@ensure_csrf_cookie
def index(request):
    return render(request, "chat/index.html")


@session_api("GET", "POST")
def conversations(request):
    if request.method == "GET":
        items = conversation_list(request.user).order_by("-updated_at", "-pk")
        return JsonResponse(
            {"conversations": [conversation_data(item, request.user) for item in items]}
        )

    if request.content_type != "application/json":
        return error("Yêu cầu phải sử dụng định dạng JSON.", 415)
    users = get_user_model().objects
    try:
        payload = json.loads(request.body)
        address = payload.get("recipient") if isinstance(payload, dict) else None
        address = users.normalize_email(address) if isinstance(address, str) else ""
        validate_email(address)
    except RequestDataTooBig:
        return error("Yêu cầu vượt quá giới hạn dung lượng.", 413)
    except (ValueError, ValidationError):
        return error("Vui lòng nhập địa chỉ email hợp lệ.", 400)
    if address == request.user.email:
        return error("Vui lòng nhập email của người nhận khác.", 400)

    recipient = users.filter(email=address, is_active=True).first()
    if recipient is None:
        return error("Không tìm thấy người nhận.", 404)

    participant_one, participant_two = sorted([request.user.pk, recipient.pk])
    conversation, created = Conversation.objects.get_or_create(
        participant_one_id=participant_one, participant_two_id=participant_two
    )
    conversation = conversation_list(request.user).get(pk=conversation.pk)
    return JsonResponse(
        {"conversation": conversation_data(conversation, request.user)}, status=201 if created else 200
    )


@session_api("GET", "POST")
def messages(request, conversation_id):
    conversation = Conversation.objects.filter(
        member_filter(request.user), pk=conversation_id
    ).first()
    if conversation is None:
        return error("Không tìm thấy cuộc trò chuyện.", 404)
    if request.method == "POST":
        return send_message(request, conversation)
    return list_messages(request, conversation)


def list_messages(request, conversation):
    after = request.GET.get("after")
    before = request.GET.get("before")
    raw_cursor = after if after is not None else before
    try:
        if after is not None and before is not None:
            raise ValueError
        cursor = int(raw_cursor) if raw_cursor is not None else None
        if cursor is not None and not 0 <= cursor < 2**63:
            raise ValueError
    except ValueError:
        return error("Mốc tải tin nhắn không hợp lệ.", 400)

    items = conversation.messages.select_related("sender").prefetch_related("attachments")
    if after is not None:
        items = items.filter(pk__gt=cursor).order_by("pk")
    else:
        if before is not None:
            items = items.filter(pk__lt=cursor)
        items = items.order_by("-pk")

    page = list(items[:PAGE_SIZE + 1])
    has_more = len(page) > PAGE_SIZE
    page = page[:PAGE_SIZE]
    if after is None:
        page.reverse()
    return JsonResponse(
        {"messages": [message_data(item, request.user) for item in page], "has_more": has_more}
    )


def send_message(request, conversation):
    if request.content_type != "multipart/form-data":
        return error("Yêu cầu gửi tin nhắn phải sử dụng dữ liệu biểu mẫu.", 415)
    body = request.POST.get("body", "").strip()
    upload_error = getattr(request, "message_upload_error", None)
    if upload_error:
        return error(upload_error, 413)
    files = request.FILES.getlist("files")
    if not body and not files:
        return error("Vui lòng nhập tin nhắn hoặc đính kèm tệp.", 400)
    if len(body) > MAX_BODY_LENGTH:
        return error("Tin nhắn có độ dài tối đa 4.000 ký tự.", 400)
    if len(files) > uploads.MAX_FILES:
        return error(uploads.FILE_COUNT_ERROR, 413)
    if any(upload.size > uploads.MAX_FILE_BYTES for upload in files):
        return error(uploads.FILE_SIZE_ERROR, 413)
    if sum(upload.size for upload in files) > uploads.MAX_TOTAL_BYTES:
        return error(uploads.TOTAL_SIZE_ERROR, 413)

    try:
        accepted = [(upload, uploads.inspect_upload(upload)) for upload in files]
    except ValueError as exc:
        return error(str(exc), 400)

    stored = []
    try:
        with transaction.atomic():
            message = Message.objects.create(conversation=conversation, sender=request.user, body=body)
            for upload, (name, extension, kind, content_type) in accepted:
                item = Attachment(
                    message=message, name=name, size=upload.size, kind=kind, content_type=content_type
                )
                location = f"chat/{uuid4().hex}{extension}"
                storage = item.file.storage
                # Keep the target so a partial filesystem write can also be removed.
                stored.append((storage, location))
                item.file.save(location, upload, save=False)
                if item.file.name != location:
                    stored.append((storage, item.file.name))
                item.save()
            conversation.save(update_fields=["updated_at"])
    except (DatabaseError, OSError):
        logger.exception("Could not store chat message")
        for storage, location in stored:
            try:
                storage.delete(location)
            except OSError:
                logger.exception("Could not remove an incomplete chat upload")
        return error("Chưa thể lưu tin nhắn. Vui lòng thử lại.", 503)

    return JsonResponse({"message": message_data(message, request.user)}, status=201)


@session_api("GET", "HEAD")
def attachment(request, attachment_id, preview=False):
    item = Attachment.objects.filter(
        Q(message__conversation__participant_one=request.user)
        | Q(message__conversation__participant_two=request.user),
        pk=attachment_id,
    ).first()
    if item is None or (preview and item.kind != Attachment.Kind.IMAGE):
        return error("Không tìm thấy tệp đính kèm.", 404)
    try:
        stream = item.file.open("rb")
    except FileNotFoundError:
        return error("Không tìm thấy tệp đính kèm.", 404)
    response = FileResponse(
        stream, as_attachment=not preview, filename=item.name, content_type=item.content_type
    )
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "sandbox; default-src 'none'"
    return response
