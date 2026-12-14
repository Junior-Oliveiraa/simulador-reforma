// Função serverless (Vercel). Configure no painel da hospedagem:
//   LEAD_WEBHOOK_URL   endereço do webhook ou do CRM
//   LEAD_WEBHOOK_TOKEN chave enviada como "Authorization: Bearer ..." (fica só no servidor)
import { handleLead } from '../lib/lead.js';

export async function POST(request) {
  return handleLead(request, process.env);
}
