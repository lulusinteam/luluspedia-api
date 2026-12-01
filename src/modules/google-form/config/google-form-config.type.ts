export type GoogleFormConfig = {
  /** Secret bersama dengan Apps Script; webhook ditolak bila kosong. */
  webhookSecret?: string;
  /** Nama program di email pendaftaran berhasil. */
  programName: string;
  /** Periode pelaksanaan di email pendaftaran berhasil. */
  period: string;
};
