# Gestão Blooming Club

App web (PWA) para controlar pedidos e produção: fila por prioridade, prazos, data de entrega, valor, pagamento e observações. Instala na tela inicial do celular e funciona sem internet. Os dados ficam no Firebase e sincronizam na hora entre todos da equipe.

## O que o app faz

- **Fila única** numerada, ordenada pela data de entrega (confirmada ou prevista; sem data vai para o fim) e, no mesmo dia, pela prioridade (Urgente, Alta, Normal, Baixa).
- **Finalizados:** o pedido sai da fila só quando estiver entregue **e** pago. Entregue sem pagamento continua na fila com o botão "Marcar pago".
- **Data de entrega confirmada ou prevista.** Pedidos sem data fechada podem ter uma previsão, que aparece com borda tracejada e não conta como atraso. Pedidos sem nenhuma data aparecem como "Sem data".
- **Botões Produzido, Entregue e Pago** em cada cartão: um toque marca, outro toque desmarca. Ao marcar "Entregue", a data de entrega é preenchida com o dia. A etapa "Em produção" e o cancelamento ficam no formulário do pedido.
- **Pagamento:** Não pago, Sinal pago (com valor recebido) ou Pago.
- **Painel no topo** (`producao-dash.js`): quantos estão a produzir (na fila e em produção), prontos, atrasados (com o mais antigo) e quanto falta receber; gráfico das entregas dos próximos 14 dias (entrega combinada, previsão e o que já passou da data); etapas e entregues no mês. Abaixo dele ficam as abas Fila, Finalizados e Todos, a busca e o filtro de pagamento.
- **Filtros** por pagamento e busca por cliente/descrição.
- **WhatsApp** do cliente com um toque.
- **Login da equipe:** cada pessoa entra com a conta Google ou com o próprio e-mail e senha. O administrador cria, bloqueia e libera as contas em *Ajustes → Equipe*.
- **Histórico:** cada pedido mostra quem alterou por último e quando (o nome da conta de quem alterou).
- **Exportar planilha (CSV)** em Ajustes, para backup ou abrir no Excel/Google Planilhas.

Sem o Firebase configurado, o app roda em **modo de teste**: tudo fica salvo só no aparelho.

---

## 1. Configurar o Firebase (uma vez, ~5 minutos)

A equipe entra com **e-mail e senha** (Firebase Authentication). Os dados ficam em `equipes/{chave}/...`, e a chave fica guardada no perfil de cada pessoa (`membros/{uid}`), nunca no código. Enquanto a troca para o login não termina, o **link com a chave** (`https://cafes.bloomingclub.com.br/#k=CHAVE`) ainda funciona: a tela de entrada mostra "Continuar pelo link da equipe".

### Login da equipe

- **No Firebase:** *Authentication → Método de login → E-mail/senha* e *Google* ativados; em *Configurações → Domínios autorizados*, `cafes.bloomingclub.com.br`.
- **Perfis:** coleção `membros`, um documento por pessoa (id = uid da conta) com `nome`, `email`, `papel` (`admin` ou `equipe`), `ativo` e `chave`. O primeiro administrador é criado direto no Firebase; os demais, pelo app.
- **Adicionar pessoa:** *Ajustes → Equipe → Adicionar pessoa* (nome e e-mail). O app cria a conta e manda o e-mail de "redefinir senha", para a pessoa criar a própria senha. Na lista dá para reenviar o e-mail, bloquear e liberar.
- **Entrar com Google:** abre a janela do Google. Para Gmail, o Firebase junta com a conta criada pelo administrador (mesmo acesso). No app instalado no iPhone a janela pode não voltar sozinha; aí, entrar com e-mail e senha.
- **Esqueci minha senha:** na tela de entrada, com o e-mail preenchido. Serve também para quem só usava o Google e quer criar uma senha.
- **Desligar o link:** quando todos tiverem conta, trocar a regra de `equipes` pela versão "DEPOIS DA TROCA" do `firestore.rules`. A partir daí, bloquear uma pessoa tira o acesso na hora, sem trocar a chave.

1. Acesse **console.firebase.google.com**, clique em **Criar projeto** (ex.: `producao-blooming`). O Google Analytics pode ficar desativado.
2. **Banco de dados:** *Firestore Database → Criar banco de dados*. Edição **Standard**, local **southamerica-east1 (São Paulo)**, modo **produção**.
3. **Regras:** no Firestore, aba **Regras**. Cole o conteúdo de `firestore.rules`, troque `CHAVE_DA_EQUIPE` pela chave do link da equipe e clique em **Publicar**.
   - A chave verdadeira **não** deve ser salva neste repositório, porque ele é público.
4. **Pegar a configuração:** engrenagem ⚙ → *Configurações do projeto* → em "Seus apps", ícone **</>** (Web), apelido `producao`, **Registrar app** (sem Firebase Hosting). Copie o objeto `firebaseConfig` para o arquivo `config.js`, no lugar de `null`.

> Os dados do `firebaseConfig` não são senha; eles só identificam o projeto. Quem protege os pedidos é a chave do link, conferida pelas regras do passo 3.

**Para trocar a chave** (normalmente não é preciso: com o login, basta bloquear a pessoa): crie uma chave nova, coloque nas regras e publique, e mande o link novo para a equipe. Os pedidos ficam guardados por chave, então avise antes para exportar a planilha ou peça ajuda para migrar os dados.

O plano gratuito (Spark) do Firebase cobre com folga o uso de uma equipe pequena.

## 2. Publicar no GitHub Pages

1. No repositório, vá em **Settings → Pages**.
2. Em *Source*, escolha **Deploy from a branch**, branch **main**, pasta **/ (root)** e salve.
3. Em 1 ou 2 minutos o endereço aparece no topo da página.

**Endereço próprio:** o app abre em `https://cafes.bloomingclub.com.br`. O arquivo `CNAME` deste repositório guarda esse endereço, e no painel do domínio existe um registro CNAME `cafes` apontando para `dripcoffeecafes-cyber.github.io`. Em *Settings → Pages*, a opção **Enforce HTTPS** fica marcada. O endereço antigo do GitHub redireciona sozinho para o novo.

No plano gratuito do GitHub, o Pages só funciona com repositório **público**. O código fica visível, mas os pedidos não: eles ficam no Firebase e só abrem com a chave do link da equipe.

## 3. Instalar no celular

Abra `https://cafes.bloomingclub.com.br` e entre com o seu e-mail e a sua senha. A conta fica guardada no aparelho; para sair, *Ajustes → Sua conta → Sair*.


- **iPhone:** abra o endereço no **Safari** → botão Compartilhar → **Adicionar à Tela de Início**.
- **Android:** abra no **Chrome** → aparece "Instalar app" (ou menu ⋮ → **Instalar app**).

## Atualizar o app

Depois de alterar qualquer arquivo, aumente a versão na primeira linha de `sw.js` (ex.: `producao-v1` → `producao-v2`). Assim os celulares baixam a versão nova na próxima abertura.

## Passar pedidos do modo de teste para a nuvem

Se cadastrou pedidos antes de configurar o Firebase, abra o app no mesmo aparelho pelo link da equipe → **Ajustes → Enviar pedidos deste aparelho para a nuvem**.

## Arquivos

| Arquivo | Para que serve |
|---|---|
| `index.html` | Telas do app |
| `styles.css` | Visual |
| `app.js` | Lógica: fila, formulário, filtros, resumo, exportação |
| `store.js` | Onde os dados são salvos (aparelho ou Firebase) |
| `config.js` | Configuração do Firebase |
| `sw.js` | Funcionamento offline e instalação |
| `manifest.webmanifest`, `icons/` | Nome e ícone do app instalado |
| `firestore.rules` | Modelo das regras de acesso (a chave real fica só no Firebase) |
| `financeiro.js` | Área Recebíveis: o que vai cair na conta pelo Pagar.me e pelo Mercado Pago, com gráfico (só leitura) |
| `painel.js` | Áreas Painel, Vendas e Clientes do sistema de gestão (só leitura) |
| `assinaturas.js` | Aba Assinaturas: números do clube, gráficos, lista com filtros, ficha da assinatura e CSV (só leitura) |
| `assinaturas-modelo.js` | Contas das assinaturas: status, receita por mês, cancelamento, safras, próximas cobranças, falhas, motivos (funções puras) |
| `gestao-ui.js` | Peças de tela de ERP: tabela de dados (cabeçalho fixo, ordenar, números à direita, linha marcada, Mostrar mais, total), barra de filtros combináveis com etiquetas e Limpar tudo, painel lateral de detalhes, estados carregando / vazio / erro, CSV (só monta tela) |
| `clientes-modelo.js` | Clientes só da Betalabs (cadastro completo) com as compras ligadas pelo pedido; o resto vira "Cliente não informado" (funções puras) |
| `relatorios.js` | Área Relatórios: monta relatório com base, colunas, filtros e agrupamento; modelos salvos, CSV e impressão / PDF |
| `vendas-modelo.js` | Contas das vendas: canais, períodos, resumo, produtos, clientes, vendas diretas (funções puras, sem tela) |
| `vendas-diretas.js` | Tela Venda direta (lançamento rápido de venda fora da loja) e a pergunta de onde caiu o dinheiro ao marcar um pedido como Pago |
| `graficos.js` | Gráficos em SVG sem biblioteca: colunas empilhadas, ranking, barra de partes, dica ao tocar |
| `tema.css` | Visual do sistema de gestão (entra depois do `styles.css`) |
| `producao-dash.js` | Painel do topo da Produção (números, entregas dos próximos 14 dias, etapas); só lê os pedidos |
| `dash.js` | Peças do painel do topo de Leads, Notas, Produtos, Custos e Extração (números, cartões, barras); só contam o que cada tela já tem, nada é gravado |
| `gestao/index.html` | O endereço `/gestao` abre o app |
| `fluxo.js` | Área Fluxo de caixa (telas, migração do painel antigo, importação de extratos, conciliação automática do Pagar.me e do Mercado Pago) |
| `fluxo/calculo.js` | Contas do fluxo: saldos, previstos, resultado do mês, leitura da cópia do painel (funções puras) |
| `fluxo/importar.js`, `relatorios.js`, `chaves.js`, `rotina.js`, `motor.js` | Motor do painel Fluxo de Caixa BLOOMING, reaproveitado com a mesma lógica (só ajustes pequenos no `chaves.js`: tarifa acompanha o previsto do Mercado Pago que muda de data ou vira realizado (com o valor real), número curto não casa com outro id, e tarifa do extrato do Mercado Pago sem regra vai para Taxas): lê OFX, faturas, relatórios e as leituras automáticas do Pagar.me e do Mercado Pago, evita duplicidade por chave e gera os previstos pelas regras. Carregado só quando a área abre |

## Painéis do topo das telas de operação

Em prévia desde 07/12/2026 (ramo `visual-producao`, que inclui o botão Gestão do celular), para publicar junto, uma vez só, com o ok do Adriano. Cada tela mantém tudo o que já fazia; o painel só mostra números do que ela já tem:

- **Produção:** ver "Painel no topo" acima.
- **Leads:** em aberto (novos, em conversa, orçados), retornos a fazer (atrasados em destaque), fechados e perdidos, taxa de fechamento; funil por etapa e leads por origem.
- **Notas:** pendentes, atrasadas, para os próximos 7 dias, anotações e pendências feitas em 30 dias; pendências por prazo e por etiqueta.
- **Produtos:** quantos produtos (caixas e itens), quantos aparecem no site, sem foto e sem preço; por categoria e o que falta no cadastro. Não sugere nem muda preço.
- **Custos:** fichas de produto (e quantas precisam de ajuste), insumos sem custo, processos e canais; fichas por tipo e os maiores custos por unidade. Mostra só custo, nunca preço.
- **Extração:** preparos salvos, proporção, tempo e nota médios; preparos por método e cafés mais preparados.
- **Orçar kit:** segue como tela de montagem (caixa, itens, enviar), no visual novo, sem painel: lá o que importa é o kit que está sendo montado.

## Página do cliente (Monte seu kit)

- Endereço: `https://cafes.bloomingclub.com.br/kit/` (pasta `kit/`). Abre sem login e mostra só o montador, em 3 etapas com indicador no topo: **Caixa → Itens → Enviar**. Na escolha da caixa aparece a foto do item (a caixa); "Ver kit montado" abre a foto principal ampliada, com "Escolher esta caixa". Escolher a caixa já leva aos itens; os itens têm o **+** na foto, menu de categorias fixo e − / + (o − no último tira do kit, com "Desfazer"). O **Seu kit** fica sempre à vista (painel ao lado no computador; barra com gaveta no celular) com o **valor estimado por kit** (não o preço de cada item). Na última etapa, revisão e dados (nome, WhatsApp, quantidade de kits e observações). A escolha fica guardada no aparelho se a pessoa sair, e o botão voltar do celular volta uma etapa. O pedido vai para a aba **Leads** e o WhatsApp abre com o resumo para a equipe.
- **Catálogo público:** coleção `catalogo` (na raiz do Firestore), com só nome, categoria, foto e preço de venda. O app da equipe atualiza sozinho a partir dos produtos marcados *Mostrar na página do cliente* (precisa ter preço; selo "no site" na lista). Só quem entrou com a conta grava.
- **Pedidos:** coleção `solicitacoes`. Qualquer um cria (as regras conferem os campos); o app da equipe, com alguém conectado pela conta, transforma cada pedido em lead (origem Site, com o kit) e apaga o pedido. No lead, *Orçar kit* abre o montador com a escolha do cliente.
- A regra do preço (cafés abaixo de R$ 120 → +10%) fica em `regras-kit.js`, usado pelo app e pela página.
- Link para copiar: *Ajustes → Página do cliente*.

## Kits de presente (áreas Orçar kit e Produtos)

- **Produtos e preços:** cada produto tem foto, categoria (Cafés, Acessórios, Xícaras ou Caixas), preço de venda e custo opcional. O preço pode ser trocado direto na lista, para a atualização do mês.
- **Caixas:** são os produtos da categoria Caixas (antiga "Outros"; os documentos salvos não mudam). Cada caixa tem duas fotos: a foto do item (aparece entre os itens do kit) e a foto principal do orçamento (campo `fotoPrincipal`, o kit montado com a caixa). Dá para usar como principal uma foto da coleção antiga `caixas`, que fica só para leitura.
- **Regra dos cafés:** se os produtos da categoria Cafés no kit somam menos de R$ 120, o valor do kit sobe 10%. Com R$ 120 ou mais em cafés, vale o preço cadastrado de cada item. Kit sem café também leva os 10%.
- **Montar kit:** escolha a caixa, depois os itens (+ / −), a quantidade de kits e o desconto. O valor soma a caixa e os itens; a margem aparece só para a equipe.
  - **Gerar imagem:** cria a imagem para o cliente ("Kit Blooming Club Cafés", caixa, foto principal 4:3 com a legenda de demonstração, itens em cartões com foto e quantidade, valores). Com até 5 itens a imagem tem 1080×1440 (3:4); com mais itens entra mais uma linha de cartões e a imagem cresce em altura, sem mexer na foto principal. Dá para enviar direto pelo compartilhar do celular, baixar ou copiar o texto.
  - **Criar pedido:** abre o pedido já com cliente, descrição e valor.
- Os dados ficam em `equipes/{chave}/caixas` e `equipes/{chave}/itens`, cobertos pelas mesmas regras do Firestore.

## Gestão (Painel, Vendas, Clientes, Recebíveis, Venda direta)

Sistema de gestão dos sócios, dentro deste mesmo app (mesmo login, mesmo endereço; `/gestao` também abre). No ar desde 07/12/2026, com o ok do Adriano (veio do ramo `sistema-novo`); ele conferiu Produção, Orçar kit com fotos e Recebíveis com os dados reais no mesmo dia. Para voltar à versão anterior, o último commit antes dele é `f490a95`. Plano: este sistema faz tudo o que o app de gestão antigo fazia; desligar o antigo só com novo ok do Adriano (decisão de 07/12/2026).

- **Painel:** faturamento do período com comparação, pedidos, ticket médio, a receber em 30 dias, faturamento mês a mês por canal, divisão por canal, mais vendidos, clientes da loja, a receber por dia.
- **Regra de ouro (Adriano, 07/12/2026):** o sistema é só de gestão e leitura em relação às APIs (Pagar.me, Mercado Pago, Betalabs): nunca altera, apaga nem manda nada de volta para elas. O que se grava no app é o que é do app: vendas diretas, fluxo de caixa e modelos de relatório.
- **Vendas (no ar desde 07/12/2026 como v68, com o ok do Adriano; para voltar, `3c2a306` = v67):** todas as vendas numa lista só (API e lançadas à mão), com filtros que se combinam: busca (cliente, produto, nº do pedido), período (atalhos e datas), canal, origem (API ou manual), fonte, pagamento, situação e faixa de valor. Cada filtro vira uma etiqueta com ×, e "Limpar tudo" tira todos. Tocar no cliente, canal, origem ou pagamento de uma linha, numa linha de "Por canal", "Formas" ou "Produtos" filtra por aquilo. Os números do topo e o gráfico seguem os filtros (comparação com o mesmo tanto de dias antes). Tocar numa venda abre os detalhes num painel ao lado, sem perder os filtros; de lá, o cliente. Baixar CSV na ordem da tela. Cada venda tem `fonte`, `manual`, `situacao` e `ref` (montados em `vendas-modelo.js`).
- **Clientes (Adriano, 07/12/2026: a única fonte do cadastro é a Betalabs; no ar desde 07/12/2026, v69, voltar = v68 `32071c5`; 154 clientes na primeira coleta):** a lista mostra só os clientes da Betalabs, com o cadastro completo (pessoa ou empresa, CPF/CNPJ, e-mail, telefone, nascimento, endereço, cidade, UF, etiquetas), só para os sócios. Busca, filtros (última compra, Clube, recompra, sem compras, canal, faixa de total e de pedidos), ordenar e CSV. O perfil mostra os números, o cadastro (só leitura) e as compras ligadas pelo pedido da loja. Não existe mais "+ Cliente" nem "É a mesma pessoa?"; o app não cria cliente a partir do Pagar.me, Mercado Pago, venda direta ou Produção. Venda sem cliente da Betalabs aparece como "Cliente não informado". Em 07/12/2026 havia 0 clientes cadastrados à mão em `fluxo/banco/clientes` (a coleção fica como está). A Venda direta continua com o nome livre, só para ligar com o pedido da loja.
- **Assinaturas (no ar desde 07/12/2026, v69; 131 assinaturas na primeira coleta):** aba própria com receita recorrente por mês, ativas, ticket médio, cancelamento do mês, em atraso e pediram cancelamento; barra por status; gráficos de novas × canceladas, ativas no fim de cada mês e recebido do Clube; tempo de vida, retenção por safra (mês de início), por plano, forma de pagamento e origem, próximas cobranças (30 dias), falhas de cobrança (90 dias) e motivos de cancelamento. Tocar em qualquer número filtra a lista; a lista tem os mesmos filtros e CSV das outras telas; a ficha mostra tudo da assinatura e abre o cliente. Só leitura, não muda nada na Betalabs nem preços.
- **Relatórios (no ar desde 07/12/2026, v68):** base Vendas, Clientes ou Vendas com dados do cliente; marcar, desmarcar e mudar a ordem das colunas; os mesmos filtros com etiquetas; agrupar (mês, cliente, canal, situação, origem, pagamento, fonte, UF; nos clientes, UF, cidade, mês da 1ª compra, Clube, pessoa ou empresa) com contagem, soma, ticket médio e % do total; tocar num grupo abre as linhas dele. Modelos prontos e salvos (em `fluxo/banco/relatorios`), Baixar CSV e Imprimir ou PDF (imprime todas as linhas, só o relatório). Clientes nos relatórios: colunas do cadastro da Betalabs (documento, e-mail, telefone, nascimento, endereço, cidade, UF, etiquetas, código); vendas sem cliente da Betalabs saem como "Cliente não informado" (no ar desde 07/12/2026, v69).
- **Onde fica no menu:** no computador, no menu lateral. No celular (tela com menos de 1024px), o botão **Gestão** na barra de baixo abre uma folha com todas as telas: Painel, Vendas, Clientes, Assinaturas, Recebíveis, Fluxo de caixa, Venda direta e Leads. Só aparece para quem tem *Acesso ao Financeiro* (`#botaoGestaoCel` e `#dlgGestaoCel`; ramo `celular-gestao`, em prévia desde 07/12/2026, publicar só com o ok do Adriano).
- **Venda direta (no ar desde 07/12/2026, com o ok do Adriano, que abriu a tela no app no mesmo dia; antes dela, `f0e78f4`):** lançamento rápido, no celular, de venda feita fora da loja e do Mercado Livre: empresa, cliente, o que vendeu, valor (digitado por quem lança; o app nunca sugere preço), data e onde o dinheiro caiu (Pix no Sicredi, Itaú do sócio, dinheiro, outra conta). Nada é separado por sócio (decisão do Adriano, 07/12/2026): o que vale é a conta onde o dinheiro caiu. Grava em `equipes/{chave}/vendasDiretas`. Lista do mês com o total e o total por conta; tocar numa venda edita ou exclui. O Painel e a tela Vendas têm o botão "+ Lançar venda".
- **Pedido do Mercado Livre pago em partes:** o comprador pode pagar parte com o saldo do Mercado Pago e parte no cartão (ou outra forma). Cada parte é um pagamento no Mercado Pago, mas o app junta pelo número do pedido (`pedido`) e mostra uma venda só, com o valor somado, o líquido somado e as formas juntas (ex.: "Cartão de crédito + Saldo Mercado Pago"); no quadro Formas de pagamento cada parte conta na sua forma. Caso real: pedido de 07/12/2026, R$ 73,69 no saldo + R$ 105,86 no cartão = R$ 179,55 (antes aparecia como duas vendas com valores menores). No ar desde 07/12/2026, v70; voltar = v69 `7fb0f68`.
- **Canais:** Clube = pedidos do Pagar.me com item de assinatura; Loja = demais pedidos do Pagar.me; Mercado Livre e Outros = pagamentos do Mercado Pago com `tipo` diferente de `compra` (compras da empresa ficam fora); Vendas diretas = lançamentos da tela Venda direta mais pedidos da Produção pagos fora da loja e do Mercado Livre.
- **Pedido pago vira venda direta (sem lançar de novo):** ao marcar Pago num pedido com valor (no cartão ou no formulário), o app pergunta a empresa e onde o dinheiro caiu, e grava no pedido `empresa` e `contaRecebimento`. Cancelar a pergunta não marca o pedido como pago. Conta pela data `pagoEm` e pelo `valor`. Não conta: pedido pago pela loja ou pelo Mercado Livre (`contaRecebimento: 'loja'`, porque essa venda já chega pelo coletor), pedido cancelado, pedido só com sinal e pedido pago antes de 07/12/2026 sem a conta (assim nada é contado duas vezes). Na tela Venda direta, tocar num pedido pago troca a conta.
- **Quem vê:** os sócios (perfil com `financeiro: true`); entram direto no Painel. A Operação (Produção, Kits, Leads, Custos, Notas, Extração) continua igual, com o visual novo.
- **Dados:** `vendas/*` e `financeiro/recebiveis`, gravados de hora em hora pelo coletor `gestao-coletor` (repositório privado). O README de lá é o mapa completo do sistema.

## Fluxo de caixa

Substitui o painel Fluxo de Caixa BLOOMING (artefato do claude.ai), com as mesmas contas, as 39 categorias e as regras dele. No ar desde 07/12/2026, com o ok do Adriano. O painel antigo não é alterado; desligar ele só com o ok do Adriano. O Fluxo de Caixa ADRIANO (pessoal) fica fora.

- **Abas:** Visão geral (tela inicial, pedido do Adriano em 07/12/2026: saldo total e de cada conta, com o último lançamento, e tocar na conta abre os lançamentos dela; quadros do mês: entrou, saiu, resultado e saldo em 30 dias; a receber e a pagar em 30 dias e pendentes, que levam à aba certa; "Fluxo mês a mês" com gráfico de entra e sai e tabela dos 5 meses anteriores, o atual e os 6 seguintes: entra, sai, sobra do mês e saldo no fim, e tocar no mês abre o Mês; gráfico do saldo no fim de cada mês e do saldo dia a dia até o fim do horizonte escolhido em "Planejado até", de 6 meses a 10 anos, com a reserva mínima; para onde vai e de onde vem o dinheiro no mês; próximos 7 dias e atrasados. Em "Só realizado", os últimos 12 meses só com o que já aconteceu. Ramo `fluxo-inicio`, em prévia, publicar só com o ok do Adriano), A pagar e receber, Lançamentos (busca, lançar à mão), Mês (resultado por grupo de categoria), Importar (OFX do Sicredi, faturas Sicredi e Itaú; os relatórios do Pagar.me e do Mercado Pago continuam aceitos, mas não são mais necessários), Pendentes (a classificar, retirada de sócio a confirmar, o que a importação não conseguiu casar).
- **Só realizado:** a tela principal mostra tudo (realizado e planejado). O botão "Só realizado" mostra só o que já entrou e saiu (Hoje, Lançamentos e Mês; A pagar e receber some). Não há comparação nem coluna de diferença, a pedido do Adriano. No ar em 07/12/2026 (app v67), com o ok dele, junto com o planejado sem limite e as repetições; para voltar atrás, o commit anterior é ccf9ba8 (v66).
- **Só lê dinheiro:** o app nunca paga nem transfere; só registra o que os extratos e relatórios mostram.
- **Pagar.me automático:** o coletor grava `financeiro/fluxo_pagarme` (recebíveis com transação e parcela); quando chega uma leitura nova, o app concilia sozinho: o que já estava no fluxo vira realizado no dia, cobrança nova vira previsto (lote do dia 5 ligado ao orçamento do mês), estorno e taxa em lançamento próprio. Saque para o Sicredi é transferência. Duplicidade: cada linha tem a chave `pg|transação|C ou E|parcela`; recebível lançado à mão sem chave é reconhecido pela transação antes (como o painel faz). Conferido em 07/12/2026 com os 126 recebíveis reais contra os lançamentos do painel: nenhum repetido. O que não casa vai para Pendentes uma vez só.
- **Mercado Pago automático (vendas do Mercado Livre):** o coletor grava `financeiro/fluxo_mercadopago` de hora em hora (liberações por pagamento, compras pagas com saldo e vendas devolvidas, 40 dias para trás e 60 para frente). O app concilia sozinho, pelo mesmo motor do painel: o dinheiro liberado num dia vira uma entrada "Vendas Mercado Livre liberadas em…" com a tarifa em lançamento próprio; o que o painel tinha como previsto vira realizado na data em que o MP liberou de fato (a tarifa acompanha); venda ainda não liberada fica prevista e muda de data se o MP mudar; compra paga com saldo do MP liga ao lançamento que já existe (até 3 dias) ou entra classificada pela regra. Chave de duplicidade: `mpl|pagamento`; número curto (menos de 6 dígitos) não é usado para casar. Venda devolvida que ainda está prevista vai para Pendentes. Relatório de liberações do Mercado Pago (ligado pela API em 07/12/2026, com o ok do Adriano; só a configuração do relatório, sem e-mail): o coletor pede um por dia (40 dias até ontem) e grava as linhas em `extrato` no mesmo documento; o app passa pelo motor do extrato de conta do painel (`mp-conta`): saque vira transferência para o Sicredi (ou liga à que o OFX já trouxe; o OFX depois reconhece como já lançada), taxa de antecipação vira despesa em Taxas, frete cobrado pelo MP vira despesa em Fretes, compra pelo saldo liga à compra já lançada, devolução e o que não tem regra vão para A classificar (entrada desconhecida vai para Pendentes), as reservas do MP (`reserve_*`, que entram e saem em pares) não viram lançamento, e o saldo do relatório é comparado com o saldo do fluxo no mesmo dia (cartão Automático; diferença vai para Pendentes). Chaves: venda e saque usam o id do pagamento ou do saque (as mesmas do painel); o resto leva o tipo junto (`id-tipo`) para não se confundir com a venda. Quando o previsto de um grupo vira realizado e as vendas somam o bruto previsto, a tarifa passa a ser a real do Mercado Pago (em 01/12/2026 a real foi R$ 76,35 maior que a prevista nos grupos de 22/12 e 23/12, as vendas liberadas antes). Pagamento com cartão ou Pix pelo MP entra pela fatura ou pelo OFX, não pelo saldo. Conferido em 07/12/2026 com os 25 pagamentos reais contra os 32 lançamentos do painel: nenhum repetido, rodar de novo não muda nada. Relatório real conferido em 07/12/2026 (28/10 a 06/12): saque de 03/11 reconhecido pela chave do painel, saques de 23/11 (R$ 587,03) e 01/12 (R$ 2.935,41) viram transferências para o Sicredi (o painel tinha OFX só até 18/11), taxa de antecipação de 01/12 R$ 58,72 e frete R$ 21,75 viram despesas, saldo do relatório em 06/12 R$ 189,14; rodar de novo não muda nada.
- **Previsto que já chegou:** `realizarVistas` (em `fluxo/chaves.js`) baixa o previsto no dia real; se a data nova ainda é futura, só muda a data (no Mercado Pago, junto com a tarifa).
- **Sócios:** nada é separado por sócio; retirada de sócio pergunta antes de classificar.
- **Previstos das regras (assinaturas, contas fixas, orçamentos, DAS):** entram sozinhos quando o fluxo abre, pelo motor do painel (`fluxo/motor.js`), sem o toque em Aplicar. Só cria ou ajusta previsto com data de hoje em diante e que não é `fixo`; nunca mexe em realizado e nunca dá baixa. Ajuste num previsto já vencido espera o toque em Pendentes. Cada rodada fica no registro ("Previstos das regras, automático (n)") e volta com dois toques. Roda de novo só quando os dados mudam (ex.: o DAS estimado do mês sobe quando entram vendas novas). Sem limite de tempo: os previstos são gravados no banco até `config/regras.mesesAFrente` meses à frente (24, no máximo 36), para dar baixa e conciliar; depois disso a tela calcula na hora (`planejar(..., {meses})`), até o horizonte escolhido, sem gravar nada. Na prévia de 07/12/2026 com os dados reais: 23 previstos criados, depois o DAS de 01/2027 ajustado duas vezes pelas vendas do Pagar.me e do Mercado Pago.
- **Repetições e parcelas (lançar à mão):** em "+ Lançamento", o campo Repetir: todo mês ou todo ano (sem fim, ou até o mês escolhido em "Até") e em parcelas (2 a 360). Parcelas são gravadas todas na hora ("parcela k de N") e terminam na última. Repetição: o lançamento base guarda `repete = {freq, desde, dia, valor, ate}`; cada mês vira um previsto `base~AAAAMM` (`origem: repeticao`) gravado dentro da mesma janela das regras e calculado na hora depois dela (`fluxo/calculo.js`, `planoRepeticoes` e `repeticoesVirtuais`). Mudar valor, conta ou categoria na base vale para as próximas vezes; mudar um mês só (fica `manual`) vale só para ele; "Tirar este mês" deixa a marca `pulado` e o mês não volta; "Não repete" ou um "Até" mais cedo apaga os previstos futuros que sobraram. Nunca mexe em realizado. A rodada entra no registro ("Repetições, automático (n)").
- **Receita das assinaturas (direto da Betalabs, uma a uma):** o coletor grava as assinaturas (`vendas/assinaturas_betalabs_pN`) e, em cada pedido da Betalabs, a assinatura que ele cobrou (`assinatura: {id, ciclo, plano, valorPlano}`, do campo `subscription` da API). O app (`fluxo/integra.js`, `assinaturasBetalabs`) pega cada assinatura ativa com o valor da última cobrança dela que não foi negada (total do pedido, com frete e desconto) e a forma de pagamento desse pedido; plano com prazo (ciclos sem renovação) para no último ciclo; pausada, em atraso, inativa ou encerrada fica fora e volta sozinha quando a Betalabs disser que está ativa. O motor (`fluxo/motor.js`, `planejar(..., B)`) usa isso no lugar da contagem por plano × preço de tabela, mês a mês, sem fim (gravado na janela das regras, calculado depois dela): cartão soma no orçamento do mês no Pagar.me (dia 20), boleto no dia 10, depósito na carteira no dia 5; Pix (que cai direto no Sicredi, não passa pela Pagar.me) é um previsto por assinatura no dia 5. Quem está nas regras como off-line (`config/regras.offline`) e também na Betalabs é ligado pelo nome: paga por fora → mesmo lançamento de sempre, com o valor da Betalabs; hoje paga no cartão ou boleto → sai do previsto por fora (de hoje em diante) e entra na série do cartão ou boleto, com aviso em Pendentes. Off-line que não está na Betalabs (COC Medicina) continua como era. O café do clube usa as gramas de cada assinatura (`config/planos.gramasCafe` pelo nome; nome novo sem tabela: 250 g por café ou pacote, mais 100 g com Drip). Assinatura que sai tem o previsto dela de hoje em diante apagado, se nada foi ligado a ele. Quando a liberação real do Pagar.me chega, ela liga ao orçamento do mês (`orcamentoDe`) e o previsto fica só com o saldo; a taxa do cartão (3,99%) é uma saída à parte no dia 20, sobre o saldo. Sem dados da Betalabs, volta à contagem de `config/regras.assinantes`. Conferido em 07/12/2026 (workflow `conferir-assinaturas-pedidos` do `gestao-coletor`, só leitura, só contagens): 58 ativas, todas ligadas a um pedido; cobrança no dia 4; 54 cartão, 2 Pix, 1 boleto, 1 depósito; soma da última cobrança R$ 8.769/mês; das 4 off-line, 2 pagam Pix pela Betalabs, 1 passou para o cartão e a COC não está na Betalabs. Na simulação com a cópia real, janeiro de 2027 fica em R$ 8.770,80 de assinaturas (Betalabs + COC) e rodar de novo não muda nada.
- **Vendas diretas e pedidos entram sozinhos:** ao abrir o fluxo, depois do Pagar.me e do Mercado Pago, o app (`fluxo/integra.js`) lança: venda direta e pedido da Produção marcado Pago com a conta → entrada realizada na conta (Sicredi; Itaú do sócio, dinheiro e outra → carteira), categoria Vendas avulsas ou Vendas B2B; pedido ainda não pago (o mesmo "em aberto" da Produção) → a receber previsto no Sicredi, com o que falta, na data do prazo (sem prazo, a do cadastro); quando o pedido é pago, o previsto sai e entra o recebido; pago pela loja, só sai (o dinheiro vem pelo Pagar.me). Só vendas a partir de 07/12/2026 (as anteriores já estão no histórico; `config/auto.vendasDesde` muda isso). Cada um uma vez: chave `int|vd-…`, `int|pd-…`, `int|pr-…`. Já lançado à mão (mesma conta e valor, até 3 dias) → liga a ele; a receber já previsto à mão (mesmo valor, até 15 dias) → liga; venda que bate com um previsto lançado à mão → não lança e avisa em Pendentes (baixa em previsto é do dono). Venda apagada ou pedido cancelado → o lançamento criado por aqui sai, menos se já foi conciliado com o extrato (aí vai para Pendentes). Lista vazia (leitura sem internet) nunca apaga nada. O OFX do Sicredi depois reconhece a venda como já lançada. Cada rodada fica no registro ("Vendas e pedidos, automático (n)") e pode ser desfeita. Em 07/12/2026: 4 pedidos em aberto (R$ 3.163, prazos de novembro); os pagos antes de hoje não têm a conta marcada e ficam de fora.
- **Migração do painel antigo:** feita em 07/12/2026 pelo `gestao-coletor` (workflow `migrar-fluxo`), a partir da cópia do próprio painel. A tela "Trazer do painel antigo" só aparece com o fluxo vazio.
- **Dados:** `fluxo/banco/{lancamentos|contas|categorias|config|registro}` no Firestore. Leitura e escrita só para membro ativo com `financeiro: true`. O bloco dessas regras está no `gestao-coletor` (`src/regras-firebase.js`, workflow `regras-firebase`) e é publicado junto com o ok de pôr no ar.

## Recebíveis

Área que mostra o que ainda vai cair na conta, dia a dia, pelo Pagar.me e pelo Mercado Pago (valores líquidos, pela data de liberação, próximos 60 dias).

- **Quem vê:** só quem entra com a conta e tem *Acesso ao Financeiro*. O administrador liga ou desliga em *Ajustes → Equipe*. Pelo link da equipe a área nunca aparece. No computador fica no menu lateral; no celular, no botão **Gestão** da barra de baixo.
- **De onde vêm os números:** do coletor, num repositório **privado** separado (`gestao-coletor`), que roda de hora em hora no GitHub Actions e grava o documento `financeiro/recebiveis` no Firestore. As chaves do Pagar.me, do Mercado Pago e a conta de serviço do Firebase ficam só nos Secrets daquele repositório, nunca aqui (este repositório é público).
- **Só leitura:** o coletor só faz consultas (GET); não cria cobrança nem move dinheiro. O app só lê o documento.
- **Regras:** `financeiro/{doc}` e `vendas/{doc}` só podem ser lidos por membro ativo com `financeiro: true`; ninguém grava pelo app (o coletor usa a conta de serviço, que não passa pelas regras).
- **Vendas (`vendas/*`):** também gravadas pelo `gestao-coletor` (Pagar.me, Mercado Pago com as vendas do Mercado Livre, Betalabs). Lidas pelo Painel, Vendas e Clientes. Pedidos da Betalabs e do Pagar.me se juntam em `vendas-modelo.js` (`vendasDe`) sem contar a mesma venda duas vezes: casam pelo ID da transação (ou valor igual com até 1 dia), o valor vem do Pagar.me; pedido só na Betalabs entra se a loja diz que foi pago. Se esse pedido (pago por pix, por exemplo) também estiver lançado como venda direta ou marcado Pago na Produção com a conta, o app reconhece (mesmo valor, data perto e mesmo primeiro nome do cliente quando os dois têm) e conta uma vez, pela venda direta. Detalhes no README do `gestao-coletor`.
- **Mapa completo** (o que roda, onde grava, Secrets, o que fazer se parar): README do `gestao-coletor`. Mudanças no coletor ou nos dados são registradas lá.
- **`ml/`:** página que só serve para o caminho opcional de conectar o Mercado Livre direto ao coletor (não usado por enquanto).
