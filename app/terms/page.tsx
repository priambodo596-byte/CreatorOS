import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Terms of Service — CreatorOS',
  description:
    'Terms of Service for CreatorOS, a creator workspace for planning, producing, reviewing, and publishing original content to connected platforms.',
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="28 December 2026"
      intro="CreatorOS (https://creatoros.biz.id) is a web workspace that helps creators plan, produce, review, and publish their own original content. These Terms of Service govern your use of CreatorOS. By creating an account or using the service, you agree to these terms."
      sections={[
        {
          heading: '1. The service',
          paragraphs: [
            'CreatorOS provides content planning tools, AI-assisted drafting and video production tools, an asset library, an upload center, analytics views, and optional connections to third-party platforms such as TikTok, Facebook, and YouTube. AI-generated drafts and videos are prepared for your review; nothing is published to a connected platform automatically. Publishing always requires your explicit action or approval inside CreatorOS.',
          ],
        },
        {
          heading: '2. Your account',
          paragraphs: [
            'You must provide accurate registration information and keep your login credentials confidential. You are responsible for all activity under your account. Notify us at halo@creatoros.biz.id if you suspect unauthorized use of your account.',
          ],
        },
        {
          heading: '3. Your content and rights',
          paragraphs: [
            'You retain ownership of the content, images, videos, and other materials you upload or create with CreatorOS. You grant CreatorOS a limited license to store, process, and transmit that content solely to operate the service for you, including sending a video to a platform you have connected when you ask CreatorOS to do so.',
            'You may only upload or publish content that you own or have the rights to use. Do not use CreatorOS to copy, re-upload, or redistribute other people\u2019s copyrighted work without permission.',
          ],
        },
        {
          heading: '4. Connected platforms (TikTok, Facebook, YouTube)',
          paragraphs: [
            'When you connect a third-party platform account, you authorize CreatorOS to access that account only within the permissions you grant on the platform\u2019s authorization screen, and only to perform actions you initiate in CreatorOS — for example, showing your connected account name, uploading a video as a draft to your TikTok inbox, or publishing a video you have reviewed and confirmed.',
            'Your use of each connected platform remains subject to that platform\u2019s own terms, community guidelines, and developer policies. You can disconnect a platform at any time in CreatorOS (Pusat Integrasi) or revoke access from the platform\u2019s own settings; disconnecting stops further access and deletes the stored access tokens as described in our Privacy Policy.',
          ],
        },
        {
          heading: '5. Acceptable use',
          paragraphs: [
            'You agree not to use CreatorOS for spam, inauthentic engagement, deceptive or misleading content, harassment, illegal activity, or content that violates the policies of a connected platform. Where content is AI-generated or AI-assisted, you are responsible for applying any disclosure labels the destination platform requires.',
          ],
        },
        {
          heading: '6. Paid plans',
          paragraphs: [
            'Some features may require a paid package. Prices, package contents, and payment instructions are shown on the purchase page before checkout. A subscription is activated after payment is confirmed. Unless required by law, payments for an activated period are not refundable; contact halo@creatoros.biz.id if a payment was taken but your package was not activated.',
          ],
        },
        {
          heading: '7. Availability and changes',
          paragraphs: [
            'CreatorOS is provided on an "as is" basis. We may update, suspend, or discontinue features, and we may update these terms; material changes will be announced in the app or by email. Continued use after a change takes effect means you accept the updated terms.',
          ],
        },
        {
          heading: '8. Limitation of liability',
          paragraphs: [
            'To the maximum extent permitted by law, CreatorOS is not liable for indirect or consequential losses, loss of revenue, or actions taken by third-party platforms (such as content removal or account restrictions) arising from content you chose to publish.',
          ],
        },
        {
          heading: '9. Termination',
          paragraphs: [
            'You may stop using CreatorOS and request account deletion at any time by contacting halo@creatoros.biz.id. We may suspend or terminate accounts that violate these terms.',
          ],
        },
        {
          heading: '10. Contact',
          paragraphs: [
            'Questions about these terms: halo@creatoros.biz.id.',
          ],
        },
      ]}
    />
  );
}
