from django import forms
from django.contrib.auth.forms import AuthenticationForm, BaseUserCreationForm, PasswordResetForm

from .models import User


DUPLICATE_EMAIL_ERROR = "Địa chỉ email này đã có tài khoản."


class EmailAuthenticationForm(AuthenticationForm):
    username = forms.EmailField(
        label="Email",
        widget=forms.EmailInput(attrs={"autocomplete": "username", "autofocus": True}),
    )


class EmailPasswordResetForm(PasswordResetForm):
    def clean_email(self):
        return User.objects.normalize_email(self.cleaned_data["email"])


class SignUpForm(BaseUserCreationForm):
    class Meta:
        model = User
        fields = ("email",)
        widgets = {"email": forms.EmailInput(attrs={"autocomplete": "email", "autofocus": True})}

    def clean_email(self):
        email = User.objects.normalize_email(self.cleaned_data["email"])
        if User.objects.filter(email=email).exists():
            raise forms.ValidationError(DUPLICATE_EMAIL_ERROR, code="unique")
        return email
