# Sistema de Consulta de Logradouros — Porto Belo/SC

Ferramenta interna para consultar os logradouros do município (nome, tipo, bairro, CEP) e a legislação municipal de denominação, cadastrada manualmente.

## Requisitos

- Node.js 22.13 ou superior (usa o SQLite embutido do Node; não há banco externo para instalar).

## Instalação e execução

```powershell
npm install
npm start
```

Acesse `http://localhost:3000`. No primeiro acesso o sistema pede a criação da conta de administrador.

Variáveis opcionais: `PORT` (padrão 3000), `HOST` (padrão 0.0.0.0), `DATA_DIR` (padrão `./dados`), `PLANILHA_INICIAL`.

### Usuários e senhas

No PowerShell, use `npm.cmd` (o Windows pode bloquear o `npm` comum).

```powershell
npm.cmd run criar-usuario -- maria "Maria da Silva"
```

```powershell
npm.cmd run redefinir-senha -- maria
```

A senha é digitada no terminal, duas vezes, sem aparecer na tela. Redefinir a senha encerra as sessões abertas do usuário. Cada usuário também pode alterar a própria senha pelo menu lateral; isso encerra as sessões dele em outros computadores. Depois de 10 tentativas erradas, a troca de senha fica bloqueada por 15 minutos.

## Dados

- **Carga inicial:** na primeira execução (base vazia), `planilha-inicial/logradouros.xlsx` é importada automaticamente.
- **Persistência:** banco em `dados/logradouros.db` e PDFs em `dados/pdfs/`.
- **Backup:** `npm run backup` gera em `backups/` uma cópia do banco e dos PDFs, e pode ser rodado com o sistema ligado. `npm run backup -- D:\copias` grava em outra pasta. Para restaurar, pare o sistema e copie `logradouros.db` e `pdfs/` para `dados/`.
- **Backup automático:** a tarefa agendada do Windows "Portal de Logradouros - Backup diario" roda `scripts/backup-diario.cmd` todo dia às 12h (ou assim que o computador ligar, se estava desligado). Cada cópia é conferida (integridade e contagem de registros), as 30 mais recentes são mantidas e o resultado fica em `backups/backup.log`. Para criar a tarefa em outro computador, ajuste o caminho no `.cmd` e registre-a no Agendador de Tarefas.
- **Windows:** dê dois cliques em `iniciar.bat` para iniciar o sistema e abrir o navegador. Mantenha a janela aberta enquanto usar o sistema.
- **Acesso:** todo o sistema exige login. Sem sessão válida, abre a página de login, e a API responde 401.

### O que a planilha original trouxe

| Coluna | Uso no sistema |
|---|---|
| `nome_logradouro` | Nome completo; o tipo (Rua, Avenida, Servidão, Travessa, Rodovia…) é deduzido da primeira palavra |
| `lei_logradouro` | Guardada como **"Lei indicada na planilha"** (referência). Não muda o status: todas as leis começam **pendentes** |
| `codigo_logradouro`, `metragem`, `inscricao_fim` | Dados complementares exibidos nos detalhes |
| `CEP` | Vazia em todas as linhas → "Não informado" |
| *(bairro)* | Não existe na planilha → "Não informado" |

Uma linha idêntica repetida (Rua Élio Giacomelli, linhas 112 e 375) foi importada uma única vez, com anotação nas observações. Os registros que compartilham o código 291 (Rua Pedro Reig e Rua José Petermann) são logradouros diferentes e foram mantidos.

### Pesquisa de CEP (01/12/2026)

Os CEPs foram levantados na base aberta OpenCEP (dados dos Correios), consultando toda a faixa de Porto Belo (88210-000 a 88214-999):

- 215 com nome idêntico ao dos Correios;
- 44 com pequena diferença de grafia ou de tipo: o nome como consta nos Correios ficou anotado nas observações;
- 7 vias com mais de um CEP por trecho ou lado: CEP vazio, com a lista de CEPs nas observações;
- 189 ausentes da base dos Correios: CEP geral 88210-000, com anotação nas observações.

O bairro foi preenchido com o bairro dos Correios nos 261 logradouros com CEP próprio (`scripts/aplicar-bairros.js`); os demais seguem "Não informado".

Arquivos de apoio: `pesquisa-cep/revisao.csv` e `pesquisa-cep/relatorio.csv`. Scripts: `scripts/levantar-ceps.js`, `cruzar-ceps.js`, `sugerir-ceps.js` e `aplicar-revisao-cep.js`.

### Importar novas planilhas (.xlsx, .xls, .csv)

Página Logradouros → **Importar planilha**. Colunas reconhecidas: logradouro/nome_logradouro (obrigatória), tipo, bairro, CEP, lei, código, metragem, inscrição, observações.

Antes de gravar, é exibida a prévia: novos, atualizados (com o antes/depois de cada campo), sem alteração, possíveis duplicidades e linhas repetidas. Regras:

- Nenhum registro existente é excluído.
- Campos vazios na planilha não apagam informações já cadastradas.
- Leis, PDFs e links cadastrados nunca são alterados pela importação.
- Mesmo nome com bairro ou CEP diferentes é tratado como logradouro distinto (aparece como possível duplicidade, marcado para importar).

## Leis municipais

Cadastro manual por logradouro: número, ano, PDF (até 25 MB), link externo e observações. É obrigatório informar o PDF, o link ou ambos. É possível vincular várias leis ao mesmo logradouro, visualizar o PDF no sistema, baixá-lo, substituí-lo ou removê-lo. O status fica **verde (Lei cadastrada)** assim que houver ao menos uma lei, e **cinza (Lei pendente)** caso contrário.

### Conferir leis

Quem tem a permissão de leis vê **Conferir leis** no menu enquanto houver leis com "ATENÇÃO — conferir" na observação. A tela mostra o nome da rua no cadastro, a ementa, o trecho achado automaticamente (pode ser de outra rua da mesma lei: o PDF é quem vale) e o motivo. **Confirmar** troca a marca por "Conferida em … por …" e vai para o Histórico. O selo e o filtro **Transcrição** mostram as leis sem o PDF original. Cadastrar a mesma lei duas vezes na mesma rua pede confirmação.

### Importar PDFs de leis em lote

Página Logradouros → **Importar PDFs de leis**:

1. Arraste vários PDFs ou uma pasta inteira. O nome de cada arquivo deve conter o número e o ano da lei (ex.: `1323-2004.pdf`, `Lei 1.323 de 2004.pdf`).
2. A prévia mostra, para cada PDF, as ruas cuja "lei indicada na planilha" tem o mesmo número/ano. Leis de várias ruas são anexadas a todas.
3. Arquivos não reconhecidos podem receber o número/ano manualmente (ex.: `1323/2004`).
4. Nada é gravado antes da confirmação. Leis já anexadas a uma rua não são duplicadas. Se a lei só tem link ou a transcrição gerada pelo Portal, o PDF enviado entra no lugar.

A lista das leis que ainda faltam obter está em `analise-leis/leis-faltantes.csv`.

### Pesquisa no leis.org (02/12/2026)

As leis dessa lista foram procuradas no portal leis.org (`pesquisa-leis/`), pela busca do próprio site, com o Chrome automatizado (pacote DrissionPage). O site tem proteção contra robôs (Cloudflare), e a coleta passou por ela sem que se tenha registrado uma pessoa resolvendo a verificação; por isso, não rode `coletar.py` de novo sem autorização do site. Cada texto foi conferido: o número/ano do cabeçalho (ex.: "LEI Nº 467/86") e o nome do logradouro. O resultado está em `pesquisa-leis/leis-leisorg.csv` (link, ementa, artigo que denomina a rua, alterações posteriores) e `pesquisa-leis/RELATORIO.md`; `python relatorio.py` os gera de novo. As 222 leis confirmadas foram cadastradas no sistema por `node scripts/importar-leis-leisorg.js --gravar`; as outras 55 leis (57 ruas) entraram com `--conferir --gravar`, marcadas como "A conferir". Todas têm PDF de transcrição (`scripts/anexar-transcricoes-leisorg.js`), que não é o documento original.

## Identidade visual

Baseada no Manual de Identidade Visual de Porto Belo.

- **Design system:** todas as cores, fontes, espaçamentos e raios estão em variáveis CSS em `public/css/tema.css`. As cores institucionais foram conferidas no PDF (pág. 8): Mar `#0072BC`, Natureza `#00A77E`, Areia `#FFF0D9`, Sol `#FFCB04`, Cultura `#F15A30` e Pesca `#00BFD7`.
- **Marcas** (extraídas do PDF, sem redesenho): `public/img/governo-porto-belo-branco.png` (marca Governo de Porto Belo, versão branca), `porto-belo.svg` e `porto-belo-branco.svg` (marca artística, em vetor) `ondas.svg` (faixa de ondas) e `ilustra-*.svg` (sol, tucano, igreja, barco e camarão, da página "Elementos ganham vida"), usadas na página de login.
- **Fonte:** Inter, servida localmente em `public/fontes/` (licença OFL).
- **Ícones:** Lucide. Para incluir um ícone, acrescente-o em `scripts/gerar-icones.js` e rode `node scripts/gerar-icones.js`.

## Usuários e permissões

O primeiro usuário do sistema é o **administrador**, e só há um. Só ele vê a aba **Usuários**, onde cria pessoas, libera permissões, desativa o acesso e redefine senhas (provisórias: a pessoa escolhe a própria no primeiro acesso). Consultar é de todos; o resto é por permissão, conferida no servidor em cada pedido: logradouros, leis, estabelecimentos, imóveis, importar, exportar e excluir. O Histórico é só do administrador. Usuário criado pelo terminal (`npm.cmd run criar-usuario`) começa só com consulta. Se o administrador esquecer a senha, use `npm.cmd run redefinir-senha`.

## Histórico (auditoria)

Toda criação, alteração e exclusão feita pelo sistema (logradouros, leis, estabelecimentos, imóveis, importações e usuários) fica na tabela `auditoria`, com a pessoa, a data e o valor de antes e de depois. A tabela só aceita inclusão: o próprio banco recusa alterar ou apagar registros. Senhas nunca são gravadas, só o fato de terem sido trocadas. O histórico começa em 02/12/2026; o que foi feito antes e o que os scripts de `scripts/` gravam direto no banco não aparece (exceto criar usuário e redefinir senha).

## Atualizações do sistema

A aba **Atualizações** e o pop-up de novidades leem `server/atualizacoes.json`. Ao mudar o sistema, acrescente um item no começo da lista com um `id` maior que o anterior, a data (`AAAA-MM-DD`), o título e os itens (`novo`, `melhoria` ou `correcao`). Não é preciso reiniciar: quem está com o sistema aberto recebe o aviso para recarregar em até 5 minutos, e cada usuário vê o pop-up das novidades que ainda não viu naquele navegador.

## Estrutura

```
server.js            inicialização e carga inicial
server/db.js         banco SQLite e migrações versionadas
server/app.js        API (logradouros, leis, PDFs, importação, login)
server/importer.js   leitura de planilhas, prévia e aplicação
server/auth.js       senhas (scrypt) e sessões
public/              interface (Dashboard e Logradouros)
```

Para evoluir o banco, acrescente um novo passo ao final de `MIGRATIONS` em `server/db.js`.
