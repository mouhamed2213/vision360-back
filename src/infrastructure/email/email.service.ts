import type { Logger } from 'pino';
import { Resend } from 'resend';

export interface SendEmailInput {
  to: string;
  token: string;
  firstName: string;
}

export interface EmailService {
  sendVerificationEmail(input: SendEmailInput): Promise<void>;
  sendPasswordResetEmail(input: SendEmailInput): Promise<void>;
}

export interface EmailServiceConfig {
  resendApiKey?: string;
  mailFrom: string;
  frontOrigin: string;
  logger: Logger;
}

export function createEmailService(config: EmailServiceConfig): EmailService {
  const resend = config.resendApiKey ? new Resend(config.resendApiKey) : null;

  return {
    async sendVerificationEmail({ to, token, firstName }: SendEmailInput): Promise<void> {
      const verifyUrl = `${config.frontOrigin}/verify-email?token=${encodeURIComponent(token)}`;

      if (!resend) {
        config.logger.info(
          { to, mode: 'local-test' },
          'E-mail de vérification simulé en mode local (RESEND_API_KEY non défini)',
        );
        return;
      }

      const { error } = await resend.emails.send({
        from: config.mailFrom,
        to,
        subject: 'Vérifiez votre adresse e-mail — Vision 360',
        html: `<p>Bonjour ${firstName},</p><p>Cliquez sur le lien ci-dessous pour vérifier votre adresse e-mail Vision 360 :</p><p><a href="${verifyUrl}">Vérifier mon adresse e-mail</a></p>`,
      });

      if (error) {
        config.logger.error({ error, to }, "Échec d'envoi de l'e-mail de vérification");
        throw new Error("Impossible d'envoyer l'e-mail de vérification.");
      }
    },

    async sendPasswordResetEmail({ to, token, firstName }: SendEmailInput): Promise<void> {
      const resetUrl = `${config.frontOrigin}/reset-password?token=${encodeURIComponent(token)}`;

      if (!resend) {
        config.logger.info(
          { to, mode: 'local-test' },
          'E-mail de réinitialisation simulé en mode local (RESEND_API_KEY non défini)',
        );
        return;
      }

      const { error } = await resend.emails.send({
        from: config.mailFrom,
        to,
        subject: 'Réinitialisation de votre mot de passe — Vision 360',
        html: `<p>Bonjour ${firstName},</p><p>Cliquez sur le lien ci-dessous pour choisir un nouveau mot de passe Vision 360 :</p><p><a href="${resetUrl}">Réinitialiser mon mot de passe</a></p>`,
      });

      if (error) {
        config.logger.error({ error, to }, "Échec d'envoi de l'e-mail de réinitialisation");
        throw new Error("Impossible d'envoyer l'e-mail de réinitialisation.");
      }
    },
  };
}
