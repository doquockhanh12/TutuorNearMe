"""Local browser smoke for the standalone Mạch app; uses synthetic accounts/files."""

from __future__ import annotations

import io
import json
import secrets
import time
from pathlib import Path

from PIL import Image
from playwright.sync_api import expect, sync_playwright


BASE = "http://127.0.0.1:8764"
OUT = Path(__file__).resolve().parent / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)
suffix = secrets.token_hex(4)
email_a = f"qa-a-{suffix}@example.test"
email_b = f"qa-b-{suffix}@example.test"
password = f"QAtest-{secrets.token_urlsafe(12)}!"


def signup(page, email: str) -> None:
    page.goto(f"{BASE}/accounts/signup/", wait_until="networkidle")
    page.get_by_label("Email").fill(email)
    page.get_by_label("Mật khẩu", exact=True).fill(password)
    page.get_by_label("Nhập lại mật khẩu").fill(password)
    page.get_by_role("button", name="Đăng ký").click()
    expect(page.locator("#chat-app")).to_be_visible()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    desktop = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    mobile = browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=1, is_mobile=True)
    a = desktop.new_page()
    b = mobile.new_page()

    signup(a, email_a)
    a.screenshot(path=str(OUT / "desktop-empty.png"), full_page=True)

    # Verify the normal form login path for the first account.
    a.get_by_role("button", name="Đăng xuất").click()
    expect(a).to_have_url(f"{BASE}/accounts/login/")
    a.get_by_label("Email").fill(email_a)
    a.get_by_label("Mật khẩu", exact=True).fill(password)
    a.get_by_role("button", name="Đăng nhập").click()
    expect(a.locator("#chat-app")).to_be_visible()

    # Exercise the user-facing reset request and generic confirmation UI.
    a.get_by_role("button", name="Đăng xuất").click()
    a.get_by_role("link", name="Quên mật khẩu?").click()
    a.get_by_label("Email").fill(email_a)
    a.get_by_role("button", name="Gửi liên kết đặt lại").click()
    expect(a.get_by_role("heading", name="Kiểm tra hộp thư của bạn")).to_be_visible()
    a.screenshot(path=str(OUT / "password-reset-confirmation.png"), full_page=True)

    signup(b, email_b)
    expect(b.locator("#chat-app")).to_be_visible()

    # A starts a direct conversation; messaging uses the real browser UI/API.
    a.goto(f"{BASE}/accounts/login/", wait_until="networkidle")
    a.get_by_label("Email").fill(email_a)
    a.get_by_label("Mật khẩu", exact=True).fill(password)
    a.get_by_role("button", name="Đăng nhập").click()
    expect(a.locator("#chat-app")).to_be_visible()
    a.get_by_label("Cuộc trò chuyện mới").fill(email_b)
    a.get_by_role("button", name="Nhắn").click()
    expect(a.locator("#active-recipient")).to_have_text(email_b)

    first_message = f"Xin chào, mã thử {suffix}."
    a.get_by_label("Nội dung tin nhắn").fill(first_message)
    a.get_by_role("button", name="Gửi").click()
    expect(a.locator("#message-list")).to_contain_text(first_message)

    png = io.BytesIO()
    Image.new("RGB", (48, 32), (24, 88, 74)).save(png, format="PNG")
    attachments = [
        {"name": "qa-card.png", "mimeType": "image/png", "buffer": png.getvalue()},
        {"name": "qa-note.txt", "mimeType": "text/plain", "buffer": b"Fixture attachment for local browser QA."},
    ]
    a.get_by_role("button", name="Đính kèm ảnh hoặc tài liệu").click()
    a.locator("#file-input").set_input_files(attachments)
    expect(a.locator("#pending-attachments")).to_be_visible()
    a.get_by_label("Nội dung tin nhắn").fill("Tệp đính kèm thử nghiệm")
    a.get_by_role("button", name="Gửi").click()
    message_list_a = a.locator("#message-list")
    expect(message_list_a).to_contain_text("Tệp đính kèm thử nghiệm")
    expect(message_list_a.locator("img.att-image-preview")).to_be_visible()
    expect(message_list_a).to_contain_text("qa-note.txt")

    a.get_by_role("button", name="Xem ảnh qa-card.png").click()
    lightbox = a.locator("#image-lightbox")
    expect(lightbox).to_be_visible()
    expect(a.locator("#lightbox-img")).to_have_js_property("naturalWidth", 48)
    a.get_by_role("button", name="Đóng").click()
    expect(lightbox).not_to_be_visible()
    assert a.locator("#lightbox-img").get_attribute("src") is None

    # Recipient's separate session sees both messages and authorized attachments.
    expect(b.locator("#conversation-list")).to_contain_text(email_a, timeout=10000)
    b.locator("#conversation-list button").first.click()
    expect(b.locator("#active-recipient")).to_have_text(email_a)
    expect(b.locator("#message-list")).to_contain_text(first_message)
    expect(b.locator("#message-list")).to_contain_text("Tệp đính kèm thử nghiệm")
    expect(b.locator("#message-list img.att-image-preview")).to_be_visible()
    expect(b.locator("#message-list")).to_contain_text("qa-note.txt")
    mobile_metrics = b.evaluate("""() => ({width: innerWidth, docWidth: document.documentElement.scrollWidth,
      height: innerHeight, docHeight: document.documentElement.scrollHeight,
      appView: document.querySelector('#chat-app').dataset.mobileView})""")
    assert mobile_metrics["width"] == 375, mobile_metrics
    assert mobile_metrics["docWidth"] <= 375, mobile_metrics
    assert mobile_metrics["appView"] == "thread", mobile_metrics
    b.screenshot(path=str(OUT / "mobile-chat-thread.png"), full_page=True)

    reply = f"Đã nhận tệp, mã {suffix}."
    b.get_by_label("Nội dung tin nhắn").fill(reply)
    b.get_by_role("button", name="Gửi").click()
    # A remains in the open thread and receives the reply through the normal poll cycle.
    expect(a.locator("#message-list")).to_contain_text(reply, timeout=10000)

    # The recipient can retrieve the private file through the rendered UI link.
    txt_link = b.locator("#message-list a.att-download-link").filter(has_text="Tải về").last
    with b.expect_download() as download_info:
        txt_link.click()
    download = download_info.value
    assert download.suggested_filename == "qa-note.txt"

    # Desktop reload proves persisted history/files; mobile screenshot checks the 375px layout.
    a.reload(wait_until="networkidle")
    expect(a.locator("#conversation-list")).to_contain_text(email_b)
    a.locator("#conversation-list button").first.click()
    expect(a.locator("#message-list")).to_contain_text(first_message)
    expect(a.locator("#message-list img.att-image-preview")).to_be_visible()
    expect(a.locator("#message-list")).to_contain_text("qa-note.txt")
    a.screenshot(path=str(OUT / "desktop-chat-persisted.png"), full_page=True)

    # Check that the mobile app remains within the viewport while the thread is open.
    metrics = b.evaluate("""() => ({width: innerWidth, docWidth: document.documentElement.scrollWidth,
      height: innerHeight, docHeight: document.documentElement.scrollHeight,
      appView: document.querySelector('#chat-app').dataset.mobileView})""")
    b.get_by_role("button", name="Quay lại danh sách cuộc trò chuyện").click()
    expect(b.locator("#chat-app")).to_have_attribute("data-mobile-view", "list")
    list_metrics = b.evaluate("""() => ({width: innerWidth, docWidth: document.documentElement.scrollWidth,
      height: innerHeight, docHeight: document.documentElement.scrollHeight,
      appView: document.querySelector('#chat-app').dataset.mobileView})""")
    b.screenshot(path=str(OUT / "mobile-chat-list.png"), full_page=True)
    assert metrics["width"] == 375 and list_metrics["width"] == 375, {"thread": metrics, "list": list_metrics}
    assert metrics["docWidth"] <= 375 and list_metrics["docWidth"] <= 375, {"thread": metrics, "list": list_metrics}

    print(json.dumps({
        "result": "PASS",
        "checks": ["signup", "login", "password-reset-request-ui", "two-account-chat",
                   "image-and-text-attachment-send/receive", "private-download", "reload-persistence",
                   "image-lightbox-load-close-clears-src", "recipient-reply-reaches-open-thread-by-poll",
                   "375px-mobile-list-and-thread-layout"],
        "screenshots": [str(path) for path in sorted(OUT.glob("*.png"))],
        "mobile_metrics": {"thread": metrics, "list": list_metrics},
    }, ensure_ascii=False))
    browser.close()
