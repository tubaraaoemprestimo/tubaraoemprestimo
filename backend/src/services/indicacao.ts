import { prisma } from './prisma';
import { emailService } from './email';
import { sendWhatsAppMessage } from './whatsapp';

/** Liga o cliente novo a quem indicou e avisa quem indicou. Usado no cadastro com senha e no cadastro com Google. */
export async function registrarIndicacao(referralCode: string, customerId: string, user: { name: string; phone: string | null }): Promise<void> {
    const referrer = await prisma.customer.findFirst({
        where: { referralCode: referralCode }
    });

    if (referrer) {
        await prisma.referral.create({
            data: {
                referrerCustomerId: referrer.id,
                referrerCode: referralCode,
                referredCustomerId: customerId,
                referredName: user.name,
                referredPhone: user.phone || '',
                status: 'PENDING'
            }
        });
        // Notificar quem indicou
        if (referrer.phone) {
            await sendWhatsAppMessage(referrer.phone,
                `🎉 *Indicação recebida!*\n\n${user.name} se cadastrou usando seu código de indicação!\n\nQuando o empréstimo for aprovado, você receberá pontos e bônus. 🦈`
            );
        }
        if (referrer.email) {
            await emailService.send(referrer.email, '🎉 Alguém usou seu código de indicação!',
                `<div style="font-family:Arial;max-width:600px;margin:0 auto;background:#000;color:#fff;padding:30px;border-radius:12px;">
                <h1 style="color:#D4AF37;text-align:center;">🦈 Tubarão Empréstimos</h1>
                <h2 style="color:#4CAF50;">Nova Indicação!</h2>
                <p style="color:#ccc;">${user.name} se cadastrou usando seu código <strong style="color:#D4AF37;">${referralCode}</strong>.</p>
                <p style="color:#ccc;">Quando o empréstimo for aprovado, você receberá pontos e bônus!</p>
                </div>`
            );
        }
    }
}
