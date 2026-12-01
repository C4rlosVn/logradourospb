# Auditoria do Portal de Logradouros — 01/12/2026

## Corrigido

| # | Problema | Correção |
|---|---|---|
| 1 | Ao reimportar uma planilha **sem coluna "tipo"**, o tipo deduzido do nome sobrescrevia um tipo corrigido à mão (ex.: "Rua Blumenau" ajustada para Avenida voltava a ser Rua). | O tipo só é atualizado quando a planilha traz a coluna "tipo". Testado: reimportar a planilha original dá 455 registros sem alteração. |
| 2 | A importação de PDFs em lote não reconhecia como "já anexada" uma lei digitada à mão com ponto (ex.: "1.323"). Isso podia duplicar a lei. | O número é comparado sem pontuação. |
| 3 | A importação em lote não tinha limite total de envio, o que permitia encher o disco do servidor. | Limite de 2 GB por envio, com mensagem para dividir em lotes. |
| 4 | O registro de tentativas de login crescia sem limpeza. | Entradas com mais de 15 minutos são removidas automaticamente. |
| 5 | Em telas baixas, o fim do menu lateral (usuário e botão Sair) podia ficar inacessível. | O menu lateral passou a rolar. |
| 6 | Nas janelas, a tecla Tab levava o foco para a página por trás (acessibilidade). | O foco fica preso dentro da janela aberta, e Esc fecha a janela. |
| 7 | Não havia rotina de backup nem forma simples de iniciar o sistema no Windows. | `npm run backup` (banco + PDFs, pode rodar com o sistema ligado) e `iniciar.bat`. |

## Verificado sem problemas

- **Arquivos:** 129 leis com PDF, nenhum PDF órfão ou ausente, nenhuma lei duplicada na mesma rua e todos os links começam com http(s).
- **CEPs e tipos:** todos os CEPs estão no formato 00000-000, e o tipo de cada rua bate com o nome.
- **Duplicidades:** os 4 pares de nomes parecidos têm códigos e leis diferentes, então são logradouros distintos:
  - Rua João Manoel Serpa e Rua José Manoel Serpa;
  - Rua Nilta Josefa de Souza Silva e Servidão Nilta Josefa de Souza e Silva;
  - Rua Orquídea e Rua das Orquídeas;
  - Servidão Palmeiras e Rua das Palmeiras.
- **Segurança:**
  - Todo texto exibido passa por escape, então não há brecha para XSS.
  - Escrita exige login, e pedidos vindos de outros sites são bloqueados.
  - PDFs são validados pelo conteúdo do arquivo, não só pela extensão.
  - Senhas são guardadas com hash scrypt.
  - Nenhuma vulnerabilidade conhecida nas dependências (`npm audit`).

## Precisa de decisão ou ação humana

1. **Pasta do sistema.** O sistema e o banco estão numa pasta temporária, criada pelo app para esta sessão de trabalho. Mova o sistema para uma pasta permanente ou servidor da Prefeitura antes de usá-lo de verdade.
2. **Duas leis "Élio Giacomelli".**
   - A 2435/2016 dá o nome a uma rua no **Vila Nova**, perto do antigo CTG.
   - A 2930/2020 dá o nome à rua de código 333, no **Alto Perequê**.
   - A base só tem a segunda. A planilha atribui a 2435/2016 à Rua Maria Ferreti Scaburi. Pode ser uma rua que falta na base, ou uma rua que mudou de nome.
3. **6 leis "A conferir"** (filtro na página Logradouros): diferenças de nome entre a lei e a planilha.
4. **2 leis erradas na planilha:** Rua Maria Ferreti Scaburi (2435/2016) e Rua Morro do Moreira (1924/2011).
5. **268 leis anteriores a 2009** sem PDF. A lista está em `analise-leis/leis-faltantes.csv`; quando os PDFs chegarem, use "Importar PDFs de leis".
6. **194 ruas sem bairro e 189 com o CEP geral 88210-000:** completar pelo cadastro ou com uma planilha oficial.
7. **Grafia "Rua Antônio José D\`Aquino":** o nome tem uma crase (\`) no lugar do apóstrofo; nos Correios consta "Antônio José de Aquino". Corrigir pelo botão Editar, se for o caso.
8. **Senha:** troque a senha do administrador periodicamente e crie um usuário para cada pessoa (`npm run criar-usuario`).
