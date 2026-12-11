import 'server-only';
import {z} from 'zod';
import {smtpTransport} from '@/lib/mail/transport';
import {authConfig} from '@/lib/auth/config';
export async function sendSupportNotification(threadId:string){const recipient=z.email().safeParse(process.env.SUPPORT_NOTIFY_EMAIL);if(!recipient.success)throw new Error('SUPPORT_NOTIFICATION_NOT_CONFIGURED');const origin=authConfig().origin,transport=smtpTransport();try{await transport.sendMail({from:process.env.SMTP_FROM,to:recipient.data,subject:'LETO: новое сообщение в поддержке',text:`В очереди поддержки есть новое сообщение. Войдите в админку:\n${origin}/admin/support?thread=${threadId}\n\nПросмотр доступен только сотрудникам с правами поддержки.`});}finally{transport.close();}}
