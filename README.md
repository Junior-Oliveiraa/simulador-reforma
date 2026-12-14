# Simulador da reforma tributária (Pretorian)

Landing page com simulador de impacto da reforma tributária no preço e na margem,
cadastro para liberar o relatório completo e envio do lead para um webhook ou CRM.

## Antes de publicar

1. **Dados do escritório**: troque o que está entre colchetes em `js/config.js`
   (`ESCRITORIO`): cidade, registro no CRC, número do WhatsApp (só dígitos, com 55),
   link da política de privacidade e os três diferenciais.
2. **Webhook/CRM**: na hospedagem, crie as variáveis de ambiente
   - `LEAD_WEBHOOK_URL`: endereço que recebe o lead (POST em JSON)
   - `LEAD_WEBHOOK_TOKEN`: chave enviada como `Authorization: Bearer ...`
   A chave fica só no servidor. O navegador fala apenas com `/api/lead`.
3. **Medição**: se usar Google Tag Manager, preencha `RASTREAMENTO.gtmId` em
   `js/config.js`. Ele só carrega depois que a pessoa clica em "Permitir".

## Onde está cada coisa

| Arquivo | O que faz |
|---|---|
| `js/config.js` | Único arquivo de alíquotas, premissas, valores típicos, prazos e dados do escritório |
| `js/calc.js` | Motor de cálculo (roda no navegador, no servidor e nos testes) |
| `js/app.js` | Perguntas, resultado, cadastro, relatório, WhatsApp, eventos e cookies |
| `lib/lead.js` | Validação, antispam, novo cálculo no servidor e envio ao webhook |
| `lib/score.js` | Classificação quente, morno ou frio (só no servidor; o visitante não vê) |
| `api/lead.js` | Função serverless para Vercel |
| `server.mjs` | Servidor local para testes |
| `tests/calc.test.mjs` | Testes dos três regimes, do híbrido e dos casos de borda |

## Rodar e testar

```powershell
node server.mjs
```

Abra http://localhost:4321. Sem `LEAD_WEBHOOK_URL`, o lead aparece só no terminal.

```powershell
node --test tests/calc.test.mjs
```

## O que o webhook recebe

`lead` (nome, WhatsApp, e-mail, CNPJ opcional, autorização de contato comercial),
`respostas`, `resultado` (direção, `anoFinal`, `variacaoFinal`, `precoFinal`, `margemFinalMantendoPreco` e ano a ano; a simulação vai até 2029), `classificacao`
(nota, pontos e motivos), `utm` e a data de recebimento.

Regras da classificação (`lib/score.js`): pontos por faturamento (0 a 3), tamanho do
impacto (0 a 2) e interesse em trocar de contador (0 a 2). Quente com 5 ou mais,
morno com 3 ou 4, frio com 2 ou menos.

## Eventos de medição (`dataLayer`)

`sim_inicio`, `sim_etapa` (etapa e posição), `sim_conclusao` (regime e direção),
`lead_cadastro` e `whatsapp_clique` (local). Nenhum evento leva nome, e-mail,
telefone ou CNPJ.

## Antispam

Campo invisível, tempo mínimo de preenchimento e limite de 5 envios por IP a cada
10 minutos. Em ambiente serverless esse limite é por instância; para tráfego pago
alto, vale somar o Cloudflare Turnstile.

## Hospedagem

Feito para Vercel (`api/lead.js`). Em Netlify ou Cloudflare, crie uma função que
chame `handleLead(request, env)` de `lib/lead.js`, que já usa Request/Response padrão.
As fontes da marca (Plus Jakarta Sans e Open Sans SemiBold) ficam em `assets/fonts`,
servidas pelo próprio site, sem chamar o Google Fonts.
