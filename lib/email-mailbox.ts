import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase-client";

// Klien Kotak Email lewat Edge Function email-mailbox.
// Kata sandi akun mail hanya hidup server-side terenkripsi;
// browser hanya menerima status tersimpan/tidak dan isi email.

export interface MailAccount {
  address: string;
  displayName: string;
  replyTo: string | null;
  signature: string | null;
  passwordSaved: boolean;
}

export interface MailConnectionStatus {
  host: string;
  port: number;
  ok: boolean;
  message: string;
}

export interface MailboxStatus {
  accounts: MailAccount[];
  imap: MailConnectionStatus;
  smtp: MailConnectionStatus;
}

export interface MailSummary {
  uid: number;
  from: string;
  to: string;
  subject: string;
  date: string | null;
  seen: boolean;
  hasAttachments: boolean;
}

export interface MailAttachmentMeta {
  index: number;
  filename: string;
  contentType: string;
  size: number;
}

export interface MailMessage {
  uid: number;
  from: string;
  to: string;
  cc: string | null;
  subject: string;
  date: string | null;
  messageId: string | null;
  references: string | null;
  text: string | null;
  html: string | null;
  attachments: MailAttachmentMeta[];
}

export interface MailTemplate {
  id: string;
  name: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  updatedAt: string | null;
}

async function call<T>(payload: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sesi login tidak ada. Masuk lagi dulu.");
  const res = await fetch(`${supabaseUrl}/functions/v1/email-mailbox`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Permintaan gagal (${res.status}).`);
  return body as T;
}

export const mailboxStatus = () => call<MailboxStatus>({ action: "status" });

export const listMail = (input: {
  account: string;
  folder: "INBOX" | "Sent";
  search?: string;
  limit?: number;
}) =>
  call<{ messages: MailSummary[]; total: number }>({
    action: "list",
    ...input,
  });

export const readMail = (input: {
  account: string;
  folder: "INBOX" | "Sent";
  uid: number;
}) => call<{ message: MailMessage }>({ action: "read", ...input });

export const markMailRead = (input: {
  account: string;
  folder: "INBOX" | "Sent";
  uid: number;
  seen: boolean;
}) => call<{ ok: boolean }>({ action: "markRead", ...input });

export const downloadAttachment = (input: {
  account: string;
  folder: "INBOX" | "Sent";
  uid: number;
  index: number;
}) =>
  call<{ filename: string; contentType: string; base64: string }>({
    action: "attachment",
    ...input,
  });

export const sendMail = (input: {
  account: string;
  to: string;
  cc?: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  references?: string;
  templateName?: string;
  recipientName?: string;
}) => call<{ ok: boolean; message: string; followupQueued?: number }>({
  action: "send",
  ...input,
});

export interface MailAutomationRule {
  key: string;
  name: string;
  triggerType: string;
  description: string;
  templateId: string | null;
  templateName: string;
  sender: string;
  delayMinutes: number;
  enabled: boolean;
  available: boolean;
  unavailableReason: string | null;
  approvedAt: string | null;
  lastRunAt: string | null;
  updatedAt: string | null;
}

export interface MailAutomationJob {
  id: string;
  ruleKey: string;
  recipient: string;
  recipientName: string;
  sourceType: string;
  scheduledFor: string;
  status: "pending" | "sending" | "sent" | "failed" | "skipped";
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
}

export const listAutomation = () =>
  call<{ rules: MailAutomationRule[]; jobs: MailAutomationJob[] }>({
    action: "automation",
  });

export const saveAutomationRule = (input: {
  key: string;
  templateId?: string | null;
  sender: string;
  delayMinutes: number;
  enabled: boolean;
  approve?: boolean;
}) => call<{ rule: MailAutomationRule }>({ action: "automationSave", ...input });

export const testAutomationRule = (input: {
  key: string;
  recipient: string;
  recipientName?: string;
}) =>
  call<{ ok: boolean; message: string; job: MailAutomationJob | null }>({
    action: "automationTest",
    ...input,
  });

export const scheduleAutomationReminder = (input: {
  key: "meeting_reminder" | "payment_reminder";
  recipient: string;
  recipientName?: string;
  eventAt: string;
  variables: Record<string, string>;
}) =>
  call<{ ok: boolean; message: string; job: MailAutomationJob | null }>({
    action: "automationSchedule",
    ...input,
  });

export const listTemplates = () =>
  call<{ templates: MailTemplate[] }>({ action: "templates" });

export const saveTemplate = (input: {
  id?: string;
  name: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
}) => call<{ template: MailTemplate }>({ action: "templateSave", ...input });

export const deleteTemplate = (id: string) =>
  call<{ ok: boolean }>({ action: "templateDelete", id });

export const saveMailAccount = (input: {
  address: string;
  displayName: string;
  replyTo: string;
  signature: string;
  password?: string;
}) => call<{ accounts: MailAccount[] }>({ action: "saveAccount", ...input });
