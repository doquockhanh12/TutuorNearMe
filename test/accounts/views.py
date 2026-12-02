from django.conf import settings
from django.contrib.auth import login
from django.db import IntegrityError, transaction
from django.shortcuts import redirect, render
from django.views.decorators.debug import sensitive_post_parameters
from django.views.decorators.http import require_http_methods

from .forms import DUPLICATE_EMAIL_ERROR, SignUpForm
from .models import User


@sensitive_post_parameters("password1", "password2")
@require_http_methods(["GET", "POST"])
def signup(request):
    if request.user.is_authenticated:
        return redirect(settings.LOGIN_REDIRECT_URL)

    form = SignUpForm(request.POST if request.method == "POST" else None)
    if form.is_valid():
        email = form.cleaned_data["email"]
        try:
            with transaction.atomic():
                user = form.save()
        except IntegrityError:
            if not User.objects.filter(email=email).exists():
                raise
            form.add_error("email", DUPLICATE_EMAIL_ERROR)
        else:
            login(request, user)
            return redirect(settings.LOGIN_REDIRECT_URL)

    return render(request, "registration/signup.html", {"form": form})
