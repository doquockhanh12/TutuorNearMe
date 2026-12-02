from django.urls import path

from . import views

app_name = "chat"

urlpatterns = [
    path("", views.index, name="index"),
    path("api/conversations/", views.conversations, name="conversations"),
    path("api/conversations/<int:conversation_id>/messages/", views.messages, name="messages"),
    path("api/attachments/<int:attachment_id>/download/", views.attachment, name="attachment-download"),
    path(
        "api/attachments/<int:attachment_id>/preview/",
        views.attachment,
        {"preview": True},
        name="attachment-preview",
    ),
]
