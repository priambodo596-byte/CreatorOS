import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Privacy Policy — CreatorOS',
  description:
    'Privacy Policy for CreatorOS: what data we collect, how connected TikTok, Facebook, and YouTube accounts are accessed, and how to disconnect or delete your data.',
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="28 December 2026"
      intro="This Privacy Policy explains what data CreatorOS (https://creatoros.biz.id) collects, why, and how you can disconnect integrations or have your data deleted. CreatorOS is a creator workspace for planning, producing, reviewing, and publishing your own original content."
      sections={[
        {
          heading: '1. Data we collect',
          paragraphs: [
            'Account data: your name, email address, and a securely hashed password (or your identity provider details if you sign in with a third party).',
            'Content data: the ideas, scripts, images, videos, captions, and other materials you create or upload in CreatorOS, plus records of jobs, drafts, approvals, and uploads you initiate.',
            'Billing data: orders and subscription records. Payment credentials for payment gateways are entered by the account owner in the dashboard and stored encrypted on the server; card details are handled by the payment provider, not stored by CreatorOS.',
            'Technical data: basic logs needed to operate and secure the service, and browser storage used to keep you signed in.',
          ],
        },
        {
          heading: '2. Connected platforms (TikTok, Facebook, YouTube)',
          paragraphs: [
            'CreatorOS only accesses a platform account after you connect it yourself through that platform\u2019s official authorization screen, and only within the permissions (scopes) you grant there. For TikTok, depending on the scopes you approve, this can include your basic profile information (open ID, display name, avatar) so CreatorOS can show which account is connected, uploading a video you selected as a draft to your TikTok inbox, and publishing a video directly only after you review and confirm it in CreatorOS.',
            'For Facebook and YouTube, CreatorOS may access the Page or channel information and analytics needed to show your connected accounts and performance, and may publish or upload content only when you initiate and confirm that action. CreatorOS does not publish anything automatically without your approval, does not access your private messages, and does not sell platform data or use it for advertising.',
            'Access tokens and app secrets for connected platforms are stored encrypted on our server, are never sent to your browser after saving, and are used only to perform the actions described above.',
          ],
        },
        {
          heading: '3. How we use data',
          paragraphs: [
            'We use your data to operate CreatorOS for you: signing you in, running the drafting and production tools you start, showing your drafts and analytics, sending account emails (verification, password reset, and notifications you enable), processing orders, and keeping the service secure. AI features send the text or media you submit for a job to the AI provider configured for your account so the job can be completed.',
          ],
        },
        {
          heading: '4. Sharing',
          paragraphs: [
            'We do not sell your personal data. Data is shared only with service providers needed to run CreatorOS (for example, our database/storage provider and the AI or payment providers configured in the app), and with a connected platform when you ask CreatorOS to upload or publish to it. We may disclose data if required by law.',
          ],
        },
        {
          heading: '5. Disconnecting and deleting your data',
          paragraphs: [
            'You can disconnect TikTok, Facebook, or YouTube at any time in CreatorOS (Pusat Integrasi); disconnecting deletes the stored access tokens for that platform from our server and stops all further access. You can also revoke CreatorOS access from the platform\u2019s own app settings.',
            'To delete your CreatorOS account and its content, email halo@creatoros.biz.id from your account email address. We will delete your account data and stored content, except records we must keep for legal or billing purposes.',
          ],
        },
        {
          heading: '6. Retention and security',
          paragraphs: [
            'We keep your data while your account is active or as needed to provide the service. Secrets and tokens are encrypted at rest, traffic is served over HTTPS, and access to production systems is restricted. No system is perfectly secure; notify us at halo@creatoros.biz.id if you believe your account has been compromised.',
          ],
        },
        {
          heading: '7. Children',
          paragraphs: [
            'CreatorOS is not directed at children under 13 (or the minimum age required in your country), and we do not knowingly collect their data.',
          ],
        },
        {
          heading: '8. Changes and contact',
          paragraphs: [
            'We may update this policy; material changes will be announced in the app or by email, and the date at the top of this page will change. Questions or data requests: halo@creatoros.biz.id.',
          ],
        },
      ]}
    />
  );
}
