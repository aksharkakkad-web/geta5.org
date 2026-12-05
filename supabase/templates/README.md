# GetA5 signup confirmation template

Use `confirm-signup.html` for the Supabase Auth **Confirm signup** email. GetA5 V2 signups use `/v2/account/callback`, with the intended destination encoded in `returnTo`. The template lets that callback verify the one-time email token on the server and start a session in the browser that opens the link. Other redirects retain the standard Supabase confirmation URL.

Before enabling the template remotely, check that the Supabase Site URL is the exact app origin with no trailing slash and that the V2 callback is on the allowed redirect list. Rehearse a fresh signup in isolated staging. Open the email in a second browser with no signup cookies, verify sign-in and the original destination, and attempt the used link in another signed-out browser. Rehearse legacy sign-in, password recovery and any additional supported origins before updating the production template.

The Google button uses the Android and Web light rectangular PNG from the [official Google branding pack](https://developers.google.com/identity/branding-guidelines#download-pre-approved-brand-icons). The local asset is `public/brands/google-sign-in-light.png`.
