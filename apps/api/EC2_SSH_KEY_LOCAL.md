# EC2 Regula SSH key — local administration only

This is an **EC2 administration private key**, not a NestJS/Regula application credential. Never import it into NestJS, ship it to the server, commit it, upload it to a plugin, or put it in an environment variable.

## Local path (Windows)

`D:\\IE106_tutor_near_me\\apps\\api\\.local-secrets\\ssh\\tnm-regula-key.pem`

Create the directory and copy the already-downloaded file locally (PowerShell):

```powershell
$dir = 'D:\\IE106_tutor_near_me\\apps\\api\\.local-secrets\\ssh'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Copy-Item -LiteralPath "$env:USERPROFILE\\Downloads\\tnm-regula-key.pem" -Destination "$dir\\tnm-regula-key.pem"
```

Verify the filename without displaying the key content:

```powershell
Test-Path -LiteralPath 'D:\\IE106_tutor_near_me\\apps\\api\\.local-secrets\\ssh\\tnm-regula-key.pem'
```

SSH (verify the current EC2 public IP before use):

```powershell
ssh -i 'D:\\IE106_tutor_near_me\\apps\\api\\.local-secrets\\ssh\\tnm-regula-key.pem' ubuntu@<EC2_PUBLIC_IP>
```

If OpenSSH says `UNPROTECTED PRIVATE KEY FILE`, restrict NTFS ACLs to the current Windows user; do not disable strict SSH key checks. The root `.gitignore` ignores `apps/api/.local-secrets/` and the filename `tnm-regula-key.pem`. This prevents normal accidental Git inclusion but does **not** encrypt the file or protect it from other software with local read access. For stronger separation, keep private keys outside the source tree in your Windows profile or a secrets manager.
