# Leitura de contratos em PDF

Ao importar um contrato, confira a obra, as páginas, o cronograma e os valores no arquivo original. A leitura prepara um rascunho. Só o responsável pode aplicar as alterações ou registrar um acordo já assinado. O leitor não verifica a autenticidade de assinaturas.

## Instalação no servidor

No Linux com pacotes Debian ou Ubuntu, instale os leitores e o ambiente de isolamento.

```bash
sudo apt-get update
sudo apt-get install bubblewrap poppler-utils util-linux tesseract-ocr tesseract-ocr-por
npx vitest run tests/operator-extraction.test.ts
```

O teste usa PDFs fictícios em [e2e/fixtures](../e2e/fixtures), sem credenciais, e verifica a leitura de texto e de uma página digitalizada. Execute com o mesmo usuário e as mesmas restrições de serviço do servidor. O sistema precisa permitir os espaços de nomes de usuário do Bubblewrap. Sem isolamento, a importação falha. Mantenha as ferramentas de leitura atualizadas. O Canteiro continua disponível para lançamento direto no plano e no orçamento.

| Componente | Função | Licença principal |
| --- | --- | --- |
| [Poppler](https://poppler.freedesktop.org/) | Conferir estrutura, extrair texto e renderizar a página para OCR | GPL |
| [Bubblewrap](https://github.com/containers/bubblewrap) | Executar os leitores sem conexão de rede, arquivos da obra ou credenciais do processo | LGPL-2.1-or-later |
| [util-linux](https://github.com/util-linux/util-linux) | Limitar memória e tempo de CPU com prlimit | GPL para prlimit |
| [Tesseract](https://github.com/tesseract-ocr/tesseract) | Reconhecer texto localmente em uma imagem | Apache-2.0 |

São executáveis do sistema, instalados separadamente. O projeto mantém os requisitos de Node da [instalação normal](deployment.md). O tamanho da instalação depende da distribuição, das fontes e dos idiomas. Para consultar o espaço adicional antes de instalar, use `apt-get --simulate install` com os mesmos pacotes.

## Escolha do método

- **Texto do PDF** preserva a referência de página. O leitor procura nome da etapa, duas datas completas e preço em reais na mesma linha. Aceita datas como 01/09/2026 e 2026-09-01. Para extrair uma tarefa, informe o nome e as datas sob a etapa na mesma página, por exemplo `Tarefa: Pintar teto 22/09/2026 24/09/2026 Depende de: Lixar teto`. A dependência deve corresponder a uma tarefa anterior. Colunas divididas entre páginas, datas relativas, reajustes, anexos e condições implícitas exigem conferência. Uma etapa pode ficar sem preço. O valor de venda não informa o custo interno.
- **OCR** transforma todas as páginas selecionadas em imagens e reconhece o texto no servidor. Se o idioma português do Tesseract 5 estiver ausente, a leitura usa inglês e exibe um aviso. Confira caracteres parecidos, separadores decimais, anos e linhas de tabelas. Digitalizações inclinadas ou esmaecidas podem exigir digitação.
- **Preencher manualmente** confere a estrutura do arquivo sem extrair o texto nem enviar conteúdo ao provedor. Use esta opção quando preferir informar as etapas e os preços diretamente.
- **OpenAI** é uma opção adicional. Só depois do consentimento, uma consulta envia o texto extraído das páginas selecionadas e seus números ao modelo configurado. Isso pode incluir dados pessoais, valores e informações bancárias. Para reduzir a exposição, escolha somente as páginas necessárias ou use uma cópia previamente anonimizada. O arquivo e as imagens ficam no servidor. A consulta usa saída estruturada, sem ferramentas, com `store: false`, até 40.000 caracteres de dados de entrada e limite solicitado de 6.000 tokens de saída. Pode consumir créditos ou a franquia do plano. Cancelar uma leitura não desfaz um envio já realizado.

## Exemplo de composição de uma etapa

Mantenha os itens e o teto de custo sob a etapa correspondente, na mesma página. O leitor reconhece valores fixos. O exemplo abaixo separa o limite de custo interno do preço de venda e deixa o custo do trabalho em aberto.

```text
Etapa: Pintura 01/02/2026 09/02/2026 R$ 3.000,00
Teto de custo: R$ 2.400,00
Item: Tintas | R$ 1.200,00 | Custo: R$ 900,00
Item 2 - Trabalho R$ 1.800,00
Total R$ 3.000,00
```

Revise separadamente descontos, reembolsos e preços unitários. A importação aceita até 100 itens por etapa. Os itens detalham o preço e sua soma deve coincidir com o subtotal informado.

## Limites e conferência

Cada PDF pode ter até 12 MiB e 250 páginas. Selecione de 1 a 32 por leitura. O documento deve estar íntegro, sem criptografia nem JavaScript identificado pelo leitor. Cada ferramenta roda em processo isolado com até 512 MiB de espaço de endereçamento, 8 segundos de CPU e 12 segundos totais. A parte local tem até 90 segundos para terminar. A maior dimensão de uma página renderizada para OCR é 2.400 pixels. A leitura aceita até 64.000 bytes de texto por página, 80.000 caracteres no conjunto e 100 etapas.

Se o documento ultrapassar os limites, reduza a seleção ou separe o material. Se uma página não trouxer texto, tente OCR ou digitação. A revisão continua necessária mesmo sem avisos. A extração não garante a identificação de todas as cláusulas ou de todas as linhas de uma tabela. Consulte o PDF original para resolver divergências antes de aplicar o rascunho.
