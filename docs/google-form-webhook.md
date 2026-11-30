# Google Form Webhook

Responden Google Form (mis. pendaftaran try out) otomatis dibuat sebagai user (role User). User login seperti biasa dengan OTP email, jadi kepemilikan email tetap terverifikasi saat login.

## Endpoint

`POST {BACKEND_DOMAIN}/api/v1/webhooks/google-form`

Header: `x-webhook-secret: <GOOGLE_FORM_WEBHOOK_SECRET>`

```json
{ "email": "siti@example.com", "name": "Siti Rahma" }
```

Respons `data.result`:

- `created`: user baru dibuat.
- `existing`: email sudah terdaftar. Data tidak diubah, kecuali nama yang masih kosong (mis. hasil import CSV).

Error: `401` secret salah, `422` email/nama tidak valid, `503` `GOOGLE_FORM_WEBHOOK_SECRET` belum diisi.

## Setup

1. Isi `GOOGLE_FORM_WEBHOOK_SECRET` di `.env` (min 32 karakter, mis. `openssl rand -hex 32`).
2. Buka Google Form, lalu menu ⋮ → **Apps Script**. Tempel script di bawah dan sesuaikan `API_URL`, `SECRET`, dan judul pertanyaan.
3. Di Apps Script, buka **Triggers** → **Add trigger** → fungsi `onFormSubmit`, event source `From form`, event type `On form submit`.
4. Submit form uji, lalu cek log di **Executions**.

Endpoint harus bisa diakses publik. Untuk uji lokal, pakai tunnel (ngrok/cloudflared) dan arahkan `API_URL` ke sana.

```js
const API_URL = 'https://api.example.com/api/v1/webhooks/google-form';
const SECRET = 'isi-sama-dengan-GOOGLE_FORM_WEBHOOK_SECRET';
// Judul pertanyaan di form, harus sama persis.
const NAME_QUESTION = 'Nama Lengkap';
const EMAIL_QUESTION = 'Email';

function onFormSubmit(e) {
  const answers = {};
  e.response.getItemResponses().forEach(r => {
    answers[r.getItem().getTitle()] = r.getResponse();
  });

  const res = UrlFetchApp.fetch(API_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-webhook-secret': SECRET },
    payload: JSON.stringify({
      name: answers[NAME_QUESTION],
      email: answers[EMAIL_QUESTION],
    }),
    muteHttpExceptions: true,
  });

  console.log(res.getResponseCode(), res.getContentText());
}
```

Simpan secret di **Project Settings → Script Properties** bila tidak ingin tertulis di kode, lalu baca dengan `PropertiesService.getScriptProperties().getProperty('SECRET')`.
