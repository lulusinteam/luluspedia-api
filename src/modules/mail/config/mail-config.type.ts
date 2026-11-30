export type MailConfig = {
  port: number;
  host?: string;
  user?: string;
  password?: string;
  defaultEmail?: string;
  defaultName?: string;
  ignoreTLS: boolean;
  secure: boolean;
  requireTLS: boolean;
  /** Jika diisi, email dikirim lewat Brevo HTTP API, bukan SMTP. */
  brevoApiKey?: string;
};
