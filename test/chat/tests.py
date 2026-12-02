import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from PIL import Image

from .models import Attachment, Conversation, Message


class MessagingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.sender = users.create_user(email="an@example.com", password="fixture-pass-2026")
        cls.recipient = users.create_user(email="binh@example.com", password="fixture-pass-2026")
        cls.outsider = users.create_user(email="chau@example.com", password="fixture-pass-2026")

    def setUp(self):
        self.upload_root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(override_settings(MEDIA_ROOT=self.upload_root))
        self.client.force_login(self.sender)
        self.conversations_url = reverse("chat:conversations")

    def open_chat(self, recipient=None, client=None):
        recipient = recipient or self.recipient.email
        client = client or self.client
        return client.post(
            self.conversations_url, json.dumps({"recipient": recipient}), content_type="application/json"
        )

    def create_chat(self):
        response = self.open_chat()
        self.assertEqual(response.status_code, 201)
        conversation_id = response.json()["conversation"]["id"]
        return conversation_id, reverse("chat:messages", args=[conversation_id])

    def test_reverse_open_reuses_pair_and_each_participant_sees_the_other(self):
        conversation_id, messages_url = self.create_chat()
        response = self.client.post(messages_url, {"body": "Chào Bình!"})
        self.assertEqual(response.status_code, 201)
        created_message = response.json()["message"]
        self.assertTrue(created_message["is_mine"])
        self.assertTrue(created_message["created_at"].endswith("Z"))

        self.client.force_login(self.recipient)
        response = self.open_chat("  AN@example.com  ")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["conversation"]["id"], conversation_id)
        self.assertEqual(response.json()["conversation"]["recipient"], self.sender.email)
        self.assertEqual(response.json()["conversation"]["preview"], "Chào Bình!")
        self.assertEqual(Conversation.objects.count(), 1)

        received = self.client.get(messages_url).json()["messages"][0]
        self.assertEqual(received["id"], created_message["id"])
        self.assertFalse(received["is_mine"])
        self.assertEqual(received["sender"], self.sender.email)
        self.assertEqual(self.client.get(self.conversations_url).json()["conversations"][0]["id"], conversation_id)

    def test_no_self_or_unknown_recipient_and_no_public_listing(self):
        self.assertEqual(self.open_chat(self.sender.email).status_code, 400)
        self.assertEqual(self.open_chat("unknown@example.com").status_code, 404)
        self.assertEqual(self.open_chat("invalid-email").status_code, 400)
        self.assertEqual(self.client.get(self.conversations_url).json(), {"conversations": []})
        response = Client().get(self.conversations_url)
        self.assertEqual(response.status_code, 401)
        self.assertIn("error", response.json())

    def test_messages_and_files_are_private_to_both_participants(self):
        _, messages_url = self.create_chat()
        picture = io.BytesIO()
        Image.new("RGB", (3, 3), (60, 160, 80)).save(picture, "PNG")
        response = self.client.post(messages_url, {"files": [
            SimpleUploadedFile("Ảnh học tập.png", picture.getvalue(), content_type="image/png"),
            SimpleUploadedFile("ghi-chu.txt", b"Bao cao", content_type="text/plain"),
        ]})
        self.assertEqual(response.status_code, 201, response.content)
        image, document = response.json()["message"]["attachments"]
        self.assertEqual([image["kind"], document["kind"]], ["image", "document"])
        self.assertIsNone(document["preview_url"])
        self.assertEqual(image["name"], "Ảnh học tập.png")

        self.client.force_login(self.recipient)
        response = self.client.get(image["preview_url"])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Content-Type"], "image/png")
        self.assertTrue(response.headers["Content-Disposition"].startswith("inline"))
        self.assertIn("no-store", response.headers["Cache-Control"])
        self.assertEqual(b"".join(response.streaming_content), picture.getvalue())

        response = self.client.get(document["url"])
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers["Content-Disposition"].startswith("attachment"))
        self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(b"".join(response.streaming_content), b"Bao cao")
        response = self.client.get(reverse("chat:attachment-preview", args=[document["id"]]))
        self.assertEqual(response.status_code, 404)

        self.client.force_login(self.outsider)
        self.assertEqual(self.client.get(self.conversations_url).json(), {"conversations": []})
        for private_url in [messages_url, image["preview_url"], document["url"]]:
            response = self.client.get(private_url)
            self.assertEqual(response.status_code, 404)
            self.assertIn("error", response.json())
        self.assertEqual(self.client.post(messages_url, {"body": "Fixture"}).status_code, 404)
        self.assertEqual(Message.objects.count(), 1)

    def test_invalid_type_and_upload_limits_leave_no_partial_message_or_upload(self):
        _, messages_url = self.create_chat()
        self.assertEqual(self.client.post(messages_url, {"body": "   "}).status_code, 400)
        self.assertEqual(self.client.post(messages_url, {"body": "x" * 4001}).status_code, 400)
        for name in ["fixture.png", "fixture.html", "fixture.pdf"]:
            response = self.client.post(messages_url, {"files": SimpleUploadedFile(name, b"plain text")})
            self.assertEqual(response.status_code, 400)

        with patch("chat.uploads.MAX_FILE_BYTES", 10):
            response = self.client.post(messages_url, {"files": SimpleUploadedFile("a.txt", b"x" * 11)})
        self.assertEqual(response.status_code, 413)
        self.assertIn("10 MiB", response.json()["error"])

        with patch("chat.uploads.MAX_TOTAL_BYTES", 14):
            response = self.client.post(messages_url, {"files": [
                SimpleUploadedFile("a.txt", b"x" * 8), SimpleUploadedFile("b.txt", b"x" * 8),
            ]})
        self.assertEqual(response.status_code, 413)
        self.assertIn("25 MiB", response.json()["error"])

        response = self.client.post(messages_url, {"files": [
            SimpleUploadedFile(f"fixture-{i}.txt", b"x") for i in range(6)
        ]})
        self.assertEqual(response.status_code, 413)
        self.assertIn("5 tệp", response.json()["error"])
        self.assertEqual(Message.objects.count(), 0)
        self.assertEqual(Attachment.objects.count(), 0)
        self.assertEqual(list(self.upload_root.rglob("*")), [])

    def test_database_failure_rolls_back_message_and_removes_upload(self):
        _, messages_url = self.create_chat()
        with self.assertLogs("chat.views", level="ERROR"), patch(
            "chat.models.Attachment.save", side_effect=IntegrityError("Injected save failure")
        ):
            response = self.client.post(messages_url, {
                "body": "Fixture",
                "files": SimpleUploadedFile("ghi-chu.txt", b"Ghi chu"),
            })
        self.assertEqual(response.status_code, 503)
        self.assertEqual(Message.objects.count(), 0)
        self.assertEqual(Attachment.objects.count(), 0)
        self.assertFalse(any(path.is_file() for path in self.upload_root.rglob("*")))

    def test_latest_before_and_after_pages_keep_ids_ascending_and_exclusive(self):
        conversation_id, messages_url = self.create_chat()
        Message.objects.bulk_create([
            Message(conversation_id=conversation_id, sender=self.sender, body=str(i))
            for i in range(53)
        ])
        ids = list(Message.objects.values_list("id", flat=True).order_by("id"))
        latest = self.client.get(messages_url).json()
        self.assertTrue(latest["has_more"])
        self.assertEqual([item["id"] for item in latest["messages"]], ids[-50:])
        earlier = self.client.get(messages_url, {"before": ids[-50]}).json()
        self.assertFalse(earlier["has_more"])
        self.assertEqual([item["id"] for item in earlier["messages"]], ids[:3])
        after = self.client.get(messages_url, {"after": ids[0]}).json()
        self.assertTrue(after["has_more"])
        self.assertEqual([item["id"] for item in after["messages"]], ids[1:51])
        after = self.client.get(messages_url, {"after": ids[50]}).json()
        self.assertFalse(after["has_more"])
        self.assertEqual([item["id"] for item in after["messages"]], ids[51:])
        self.assertEqual(self.client.get(messages_url, {"after": 1, "before": 2}).status_code, 400)

    @override_settings(ALLOWED_HOSTS=["testserver"])
    def test_csrf_required_for_api_write(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.sender)
        missing_token = self.open_chat(client=client)
        self.assertEqual(missing_token.status_code, 403)
        self.assertIn("error", missing_token.json())

        from django.middleware.csrf import _get_new_csrf_string

        csrf_token = _get_new_csrf_string()
        client.cookies["csrftoken"] = csrf_token
        response = client.post(
            self.conversations_url,
            json.dumps({"recipient": self.recipient.email}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, 201)

