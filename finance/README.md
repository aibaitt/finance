# Nosso Mês

Painel financeiro a dois: salários, gastos fixos, compras parceladas e o **dinheiro livre** do casal, mês a mês. Feito para rodar em casa, sem nuvem, sem contas de terceiros e sem instalar dependências.

![Python](https://img.shields.io/badge/Python-3.10%2B-0c5a43) ![Sem dependências](https://img.shields.io/badge/depend%C3%AAncias-zero-0c5a43) ![SQLite](https://img.shields.io/badge/banco-SQLite-0c5a43)

## O que tem dentro

- **Dois acessos, um painel.** Cada pessoa entra com o próprio e-mail e senha e vê exatamente os mesmos dados. O servidor limita o painel a duas contas e isola os dados de cada casa.
- **Salário por pessoa e por mês.** Editar o salário de novembro não muda outubro.
- **Dinheiro livre em destaque.** Renda do mês menos todas as despesas do período — realizadas e previstas, incluindo a parcela de cada compra parcelada. Valores negativos ficam evidentes.
- **Gastos fixos.** Dia de cobrança + mês de início; o lançamento é gerado automaticamente todo mês. Em meses sem o dia escolhido (31, por exemplo), vale o último dia do mês. Ao reajustar o valor, você escolhe se vale deste mês em diante ou só do próximo, sem mexer no histórico já realizado.
- **Gastos únicos e parcelados.** Uma compra no crédito pode ser dividida em até 60 parcelas, com a primeira já paga. O total mensal considera somente a parcela do mês, e a última parcela absorve a diferença de centavos.
- **Categorias com ícones próprios.** Mercado, roupas, streaming, delivery, telefone, internet, moradia, transporte, saúde, educação, lazer e outros.
- **Visão por categoria** com rosca e totais do mês, e **comparativo dos últimos 12 meses** com gráfico e acesso rápido a cada período.
- **Sincronização ao vivo.** O que uma pessoa cadastra aparece na tela da outra em segundos, sem recarregar (SSE).
- **Interface responsiva** em português, com valores em `R$ 0,00` e datas em `dd/mm/aaaa`.

## Como rodar

Pré-requisito: **Python 3.10 ou mais recente**. Nada de `pip install`, Node ou banco externo.

```bash
# 1. crie o painel de demonstração (Ana & Bruno, com dados de exemplo)
python seed_demo.py

# 2. suba o servidor
python server.py
```

Abra **http://127.0.0.1:8765**.

### Acessos da demonstração

| Pessoa | E-mail | Senha |
| --- | --- | --- |
| Ana | `ana@demo.com` | `demo1234` |
| Bruno | `bruno@demo.com` | `demo1234` |

O botão **Entrar no painel de demonstração** na tela de login faz o mesmo caminho com um clique.

> Já existe um banco? `python seed_demo.py` não mexe nele. Para recriar o painel de demonstração do zero, use `python seed_demo.py --reset`.

### Começar do zero (sem demonstração)

Apague `data/nosso-mes.db` (ou rode com outro banco) e abra a aplicação: crie a primeira conta em **Criar conta**. O painel nasce com um código de convite; a segunda pessoa entra pelo link ou pelo código em **Ajustes**.

```bash
# banco em outro lugar
python server.py --db "C:\caminho\meu-painel.db"

# ou pela variável de ambiente
FINANCE_DB=/caminho/meu-painel.db python server.py
```

## Usar no celular e no tablet (mesma rede Wi-Fi)

```bash
python server.py --host 0.0.0.0 --port 8765
```

O servidor imprime o endereço de rede (algo como `http://192.168.0.10:8765`). Abra esse endereço no aparelho. Se o Windows pedir, libere o Python no firewall para redes privadas.

Para acesso fora de casa, prefira um túnel/VPN ou coloque um proxy HTTPS na frente. Se estiver atrás de HTTPS, suba com `COOKIE_SECURE=1` para o cookie de sessão exigir conexão segura.

## Testes

A suíte sobe um servidor temporário e cobre autenticação, convite, limite de duas pessoas, isolamento entre painéis, salários, dia 31, reajuste de fixo, pular mês, parcelamento com arredondamento, bloqueio de edição após parcela paga, relatórios e SSE.

```bash
python tests/test_api.py
```

## Onde ficam os dados

Tudo em um arquivo SQLite local (por padrão `data/nosso-mes.db`), em modo WAL. Para backup, pare o servidor e copie o arquivo — ou use `sqlite3 data/nosso-mes.db ".backup backup.db"` com o servidor rodando.

Senhas são guardadas como hash **scrypt** com salt. As sessões usam cookie `HttpOnly`/`SameSite=Lax` de 30 dias; toda escrita exige o cabeçalho `X-Requested-With` e origem válida. O servidor aplica CSP restritiva e não faz nenhuma requisição externa (a fonte Manrope é servida localmente).

## Estrutura

```
server.py                 ponto de entrada
seed_demo.py              painel de demonstração
app/
  core.py                 datas, dinheiro, categorias, senhas
  database.py             schema SQLite e conexão
  auth_repo.py            contas, sessões, convites
  expenses_repo.py        fixos, únicos, parcelados, status
  reports_repo.py         painel, categorias, comparativo
  server.py               rotas HTTP, SSE, CSRF/CSP, estáticos
static/
  index.html              shell + sprite de ícones
  css/                    base, componentes e views
  js/                     módulos ES (app, views, forms, api...)
  fonts/                  Manrope local
tests/test_api.py         testes de integração
data/                     banco (ignorado pelo git)
```

## Decisões que valem saber

- **Dinheiro em centavos** no banco e na API; formatação só na ponta.
- **Modelo de despesas**: um molde (`fixed`/`single`) gera lançamentos mensais materializados. Isso permite pular um mês de gasto fixo, preservar meses passados e editar o valor de um mês sem reescrever a história.
- **Parcelamento**: o valor total é dividido; a sobra de centavos vai para a última parcela. Alterações estruturais (valor, número de parcelas, data inicial) ficam bloqueadas depois que qualquer parcela é marcada como paga.
- **Tempo real** por SSE (`/api/events`): cada alteração incrementa a versão do painel e avisa a outra sessão, que recarrega apenas a visão atual.
- **Rotas por hash** (`#/painel?mes=2026-11`), o que permite servir tudo como arquivos estáticos sem fallback de SPA.

---

Feito para ser simples de manter: um `python server.py`, um banco, dois acessos.
