from django.http import JsonResponse
from django.views.csrf import csrf_failure as django_csrf_failure


def csrf_failure(request, reason=""):
    if request.path_info.startswith("/api/"):
        return JsonResponse({"error": "Phiên biểu mẫu đã hết hạn. Hãy tải lại trang."}, status=403)
    return django_csrf_failure(request, reason=reason)
