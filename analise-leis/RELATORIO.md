# Anexação e análise das leis de denominação — 01/12/2026

Fonte dos PDFs: o acervo do levantamento anterior (`Downloads/entrega_logradouros_porto_belo`), com 200 leis coletadas no DOM/SC e na Câmara. Desse acervo, 191 leis têm PDF.

## Resultado

| Situação | Logradouros |
|---|---:|
| Lei da planilha **confirmada** pelo texto (PDF e link anexados) | 120 |
| Lei anexada com **ATENÇÃO — conferir** (filtro "Lei a conferir" no sistema) | 6 |
| Lei de alteração anexada (lei original anterior a 2009, fora do acervo) | 2 |
| Lei já cadastrada manualmente antes da anexação (Av. José Neoli Cruz, 1679/2009) | 1 |
| Lei da planilha **possivelmente errada** (nada anexado) | 2 |
| Inconclusivo (sem texto no acervo ou lei federal) | 6 |
| Lei da planilha **não está no acervo** (quase todas anteriores a 2009) | 272 |
| Planilha **sem lei** indicada e nenhuma lei do acervo a denomina | 46 |
| **Total** | **455** |

As leis anexadas trazem, nas observações, a fonte, a ementa, a origem do PDF e o resultado da análise. A maioria dos PDFs do DOM/SC foi gerada a partir do .doc publicado, e isso está indicado em cada lei.

## Leis possivelmente erradas na planilha

| Logradouro | Lei na planilha | Parecer |
|---|---|---|
| Rua Maria Ferreti Scaburi | 2435/2016 | **Incorreta.** A lei denomina "Élio Giacomelli". Nenhuma lei do acervo denomina este logradouro. |
| Rua Morro do Moreira | 1924/2011 | **Incorreta.** A lei denomina "Morro dos Anjos" e revoga a Lei 1.286/2003. |
| Rua Dionísio Faria | 2408/2016 | A 2408/2016 deu o nome "Elano Aparecido Deecilio" (código 19); a **2988/2021** mudou para "Dionísio Faria". **Anexada a 2988/2021.** |
| Servidão Bernardino de Souza Batista | 1720/2009 | A 1720/2009 não está no acervo; a **1966/2011** denomina a servidão. **Anexada a 1966/2011.** Conferir se a 1720/2009 existe. |
| Travessa França | (sem lei) | A **3821/2026** denomina o código 176 como "Travessa França". **Anexada.** |

## Anexadas, mas com diferença de nome a conferir

| Logradouro | Lei | Diferença |
|---|---|---|
| Rua Diamantina Medeiros | 2014/2012 | A lei denomina "Diamantina **Mendes**". O sobrenome é diferente. |
| Avenida Tabelião Nomi Jacob | 2305/2015 | A lei denomina "Tabelião Nomi **Jacó Cruz**". |
| Rua Eduardo Alves | 2346/2015 | A lei denomina "Eduardo Alves **Miranda**". |

## Leis de alteração anexadas

A lei original é anterior a 2009 e não está no acervo:

- **Rua Pompilio Barbosa da Silva:** a 3765/2026 altera a 915/1996 (lei de denominação).
- **Servidão Onésio Cadore:** a 3144/2022 altera a 779/1994 e muda o tipo de "Rua" para "Servidão".

## Inconclusivos (nada anexado)

- **Rodovia Governador Mário Covas:** lei federal, fora do acervo municipal.
- **Rua Manoel Sebastião Gonçalves (1308/2004), Rua Marcos M. Mazzola (1624/2008) e Rua Sebastião Geremias das Silva (1681/2009):** o acervo só tem o título, sem texto nem PDF (LeisMunicipais).
- **Rua Nilta Josefa de Souza Silva (1044/1998) e Rua das Orquídeas (1609/2008):** a lei da planilha não está no acervo, e as leis que citam esses nomes só os usam como referência de localização.

## Arquivos

- `analise.csv` / `analise.json`: resultado por logradouro.
- `casos-duvidosos.json`: textos analisados.
- `parecer-agente.json`: parecer caso a caso.
- Backup da base antes da anexação: `dados/backup-antes-leis-2026-12-01.db`.
