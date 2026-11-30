import ms from 'ms';

export type AuthConfig = {
  secret?: string;
  expires?: ms.StringValue;
  refreshSecret?: string;
  refreshExpires?: ms.StringValue;
  forgotSecret?: string;
  forgotExpires?: ms.StringValue;
  confirmEmailSecret?: string;
  confirmEmailExpires?: ms.StringValue;
  otpExpires: ms.StringValue;
  otpResendCooldown: ms.StringValue;
  otpMaxAttempts: number;
  otpWindow: ms.StringValue;
  otpWindowMax: number;
  otpDailyFailMax: number;
  /** Email owner: selalu boleh masuk admin panel, akun admin dibuat saat login pertama. */
  ownerEmail?: string;
};
