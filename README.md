# Simulador da reforma tributária (Pretorian)

Landing page com simulador de impacto da reforma tributária no preço e na margem,
cadastro para liberar o resultado e o relatório e envio do lead ao CRM da Pretorian.

## Antes de publicar

1. **Dados do escritório**: troque o que está entre colchetes em `js/config.js`
   (`ESCRITORIO`): cidade, registro no CRC, número do WhatsApp (só dígitos, com 55),
   link da política de privacidade e os três diferenciais.
2. **Webhook/CRM**: na hospedagem, crie as variáveis de ambiente
   - `LEAD_WEBHOOK_URL`: endereço do webhook do CRM, com o `?token=` no final (POST em JSON)
   - `LEAD_WEBHOOK_TOKEN` (opcional): chave enviada como `Authorization: Bearer ...`,
     para um destino que peça a chave no cabeçalho
   A chave fica só no servidor. O navegador fala apenas com `/api/lead`.
   Para testar no computador, crie um arquivo `.env` (ele não vai para o GitHub) com
   `LEAD_WEBHOOK_URL=...`: com ele, os testes locais criam leads de verdade no CRM.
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

## Só entra resposta que existe na vida real

Cada campo tem faixa própria em `js/config.js` (`LIMITES`, `FATURAMENTO`, `DAS_FAIXA`) e a regra está em `js/calc.js`
(`validarResposta` e `validarCenario`). A tela barra o valor com o motivo, e o servidor confere de novo
(`lib/lead.js` devolve 422), então não dá para contornar pelo navegador.

- **DAS:** a faixa depende do tipo (produto ou serviço) e do faturamento, calculada pelos Anexos I a V da LC 123/2006.
  O mínimo é metade da menor alíquota efetiva da faixa, porque monofásico, substituição tributária, ISS retido e
  exportação tiram tributos do DAS. Ex.: produto com faturamento de R$ 30 mil a 100 mil por mês, de 3% a 10%.
- **Simples Nacional:** só até R$ 4,8 milhões por ano (R$ 400 mil por mês).
- **ISS:** de 2% a 5% (transporte e comunicação pagam ICMS, até 25%). **ICMS:** de 4% a 25% (0% em alimentos).
- **PIS e Cofins:** Lucro Presumido, 3,65%. Lucro Real, de 3,65% a 9,25%.
- **Créditos:** ICMS até 23% do custo e PIS/Cofins até 9,25%.
- **Venda típica:** não passa do faturamento de um mês e o preço não fica abaixo do custo.
- **Margem:** de 1% a 70% do preço. Preço, custo e impostos que dão prejuízo ou margem maior que 70% são barrados.
- **Partes do DAS:** PIS/Cofins até 35%, ICMS/ISS até 45% (35% em produto) e as duas juntas até 70%.

O "Não sei" usa os valores típicos de `TIPICOS`, e eles também passam pela conferência (há um teste que garante que
nenhum deles é barrado). Casos fora do comum levam o aviso "fale com a Pretorian". Para mudar uma faixa, edite só o
`config.js` e rode `npm test`.

## O que o webhook recebe

O formato do webhook de leads do CRM da Pretorian (`lib/crm.js`): `nome`, `email`,
`whatsapp` (com 55), `cnpj` (se informado), `formulario`, `page_url`, `utm_*`,
`mensagem` (resumo do resultado e a nota) e `respostas`: cada pergunta do simulador
com a resposta já legível, o resultado até 2029, o preço ano a ano, a classificação do
lead com os motivos e o registro de que o contato comercial foi autorizado pelo aviso
exibido no envio do formulário (não há mais caixa de marcar).

O CRM responde 200 mesmo quando recusa um lead (`{ "ok": false }`); o servidor
confere a resposta e, nesse caso, mostra o erro ao visitante com o link do WhatsApp.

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
