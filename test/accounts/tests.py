import re

from django.contrib.auth import SESSION_KEY, get_user_model
from django.core import mail
from django.test import Client, TestCase, override_settings
from django.urls import reverse


User = get_user_model()
PASSWORD = "Correct-horse77-battery"
NEW_PASSWORD = "Another-secure41-password"


class AccountTests(TestCase):
    def test_signup_normalizes_email_and_starts_a_session(self):
        response = self.client.post(
            reverse("signup"),
            {"email": "Reader@EXAMPLE.COM", "password1": PASSWORD, "password2": PASSWORD},
        )

        self.assertRedirects(response, "/", fetch_redirect_response=False)
        user = User.objects.get(email="reader@example.com")
        self.assertTrue(user.check_password(PASSWORD))
        self.assertEqual(self.client.session[SESSION_KEY], str(user.pk))

    def test_signup_rejects_duplicate_email_across_case(self):
        User.objects.create_user(email="reader@example.com", password=PASSWORD)

        response = self.client.post(
            reverse("signup"),
            {"email": "READER@EXAMPLE.COM", "password1": PASSWORD, "password2": PASSWORD},
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("email", response.context["form"].errors)
        self.assertEqual(User.objects.count(), 1)
        self.assertNotIn(SESSION_KEY, self.client.session)

    def test_login_accepts_email_with_different_case_and_logout_requires_post(self):
        user = User.objects.create_user(email="reader@example.com", password=PASSWORD)

        response = self.client.post(
            reverse("login"), {"username": "Reader@EXAMPLE.COM", "password": PASSWORD}
        )

        self.assertRedirects(response, "/", fetch_redirect_response=False)
        self.assertEqual(self.client.get(reverse("logout")).status_code, 405)
        self.assertEqual(self.client.session[SESSION_KEY], str(user.pk))
        self.assertRedirects(
            self.client.post(reverse("logout")), reverse("login"), fetch_redirect_response=False
        )
        self.assertNotIn(SESSION_KEY, self.client.session)

    def test_signup_requires_a_csrf_token(self):
        response = Client(enforce_csrf_checks=True).post(
            reverse("signup"),
            {"email": "reader@example.com", "password1": PASSWORD, "password2": PASSWORD},
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.exists())

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_password_reset_sends_link_and_accepts_it_once(self):
        user = User.objects.create_user(email="reader@bücher.example", password=PASSWORD)

        response = self.client.post(
            reverse("password_reset"), {"email": "READER@BÜCHER.example"}
        )
        self.assertRedirects(response, reverse("password_reset_done"))
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [user.email])
        token_path = re.search(r"http://testserver(\S+)", mail.outbox[0].body).group(1)

        response = self.client.get(token_path)
        self.assertEqual(response.status_code, 302)
        confirmation_path = response.url
        self.assertTrue(self.client.get(confirmation_path).context["validlink"])

        response = self.client.post(
            confirmation_path, {"new_password1": NEW_PASSWORD, "new_password2": NEW_PASSWORD}
        )

        self.assertRedirects(response, reverse("password_reset_complete"))
        user.refresh_from_db()
        self.assertTrue(user.check_password(NEW_PASSWORD))
        self.assertFalse(user.check_password(PASSWORD))
        self.assertFalse(self.client.get(token_path).context["validlink"])

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_password_reset_unknown_email_uses_same_confirmation(self):
        response = self.client.post(
            reverse("password_reset"), {"email": "unknown@example.com"}
        )

        self.assertRedirects(response, reverse("password_reset_done"))
        self.assertEqual(mail.outbox, [])
