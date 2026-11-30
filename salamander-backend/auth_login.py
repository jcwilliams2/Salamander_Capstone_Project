import requests

def looks_like_email(identifier):
    return "@" in (identifier or "")

def escape_like(value):
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

def find_email_for_username(client, username):
    name = (username or "").strip()
    if not name:
        return None
    rows = (client.table("profiles")
            .select("id")
            .ilike("username", escape_like(name))
            .limit(2)
            .execute()
            .data)
    if len(rows) != 1:
        return None
    try:
        result = client.auth.admin.get_user_by_id(rows[0]["id"])
        return result.user.email
    except Exception:
        return None

def classify_login_error(status, body):
    if status == 429:
        return "rate_limited"
    body = body if isinstance(body, dict) else {}
    text = " ".join(
            str(body.get(key, "")) for key in ("msg", "message", "error_description", "error")
    ).lower()
    if "captcha" in text:
        return "captcha"
    if "not confirmed" in text:
        return "unconfirmed"
    if status == 400 and ("invalid" in text or "credentials" in text):
        return "invalid"
    return "other"

def password_login(supabase_url, api_key, email, password, captcha_token, post=requests.post):
    try:
        response = post(
            f"{supabase_url.rstrip('/')}/auth/v1/token?grant_type=password",
            headers={"apikey": api_key, "Content-Type": "application/json"},
            json={
                "email": email,
                "password": password,
                "gotrue_meta_security": {"captcha_token": captcha_token},
            },
            timeout=15,
        )
    except Exception:
        return False, "other"

    try:
        body = response.json()
    except Exception:
        body = {}

    if response.status_code == 200:
        return True, {
            "access_token": body.get("access_token"),
            "refresh_token": body.get("refresh_token"),
            "expires_in": body.get("expires_in"),
        }
    return False, classify_login_error(response.status_code, body)