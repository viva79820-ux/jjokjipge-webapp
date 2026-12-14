"use server";

import {
  deliverSajuPreviewEmail,
  deliverSajuReportEmail,
  type SajuEmailFormState,
} from "./email-send";

export type { SajuEmailFormState };

export async function sendSajuReportEmail(
  _previous: SajuEmailFormState | null,
  form: FormData,
) {
  return deliverSajuReportEmail(form);
}

export async function sendSajuPreviewEmail(
  _previous: SajuEmailFormState | null,
  form: FormData,
) {
  return deliverSajuPreviewEmail(form);
}
