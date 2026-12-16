# Instalação e operação

## Instalar

O ambiente de referência é Linux com Node.js 22.23.1 e npm. Há um arquivo de versão e um lockfile do mise para quem já o utiliza. O servidor executa TypeScript diretamente no Node. Mantenha o código-fonte e o diretório `vendor` junto com a aplicação. O módulo nativo `better-sqlite3` pode exigir compilador C++, make e Python se não houver binário para a plataforma.

```bash
git clone https://github.com/andrepaim/canteiro.git
cd canteiro
npm ci
npm run build
npm run demo
```

Acesse [a demonstração local](http://127.0.0.1:4331). Não coloque dados pessoais nesse ambiente. O acesso é automático para todos que alcançam o servidor. Os conectores externos estão desativados.

Use `npm start` para iniciar a [instalação persistente](http://127.0.0.1:4330). A primeira execução abre uma empresa vazia. Cada execução gera uma senha aleatória e a imprime no terminal se não houver senha configurada. As sessões administrativas expiram em 12 horas e são encerradas ao reiniciar o servidor. Use uma conta do sistema dedicada, com acesso ao diretório de dados e aos conectores autorizados. Execute apenas uma instância por banco.

| Variável | Uso |
| --- | --- |
| `PORT` | Porta local do servidor. |
| `CANTEIRO_DATA` | Diretório persistente, por padrão `~/.canteiro`. Contém o SQLite, anexos e histórico. |
| `CANTEIRO_PASSWORD` | Senha administrativa de pelo menos 12 caracteres. Use um gerenciador de segredos. |
| `CANTEIRO_ORIGIN` | Origem HTTPS exata, sem caminho nem barra final. Exige senha fixa. |
| `CANTEIRO_WACLI`, `CANTEIRO_SALDO` | [Integrações opcionais e consentimento](intelligence.md). |

O servidor lê variáveis de ambiente do processo. Evite gravar senhas, conversas ou dados bancários na árvore do repositório. O banco e os backups contêm dados privados em texto legível e anexos originais. Use armazenamento protegido, com criptografia de disco e acesso restrito.

O arquivo `canteiro.sqlite.connections.sqlite` em `CANTEIRO_DATA` guarda as opções da instalação, as credenciais Pluggy e as sessões ChatGPT. Os valores ficam em texto legível no servidor. Restrinja o diretório ao usuário do serviço e proteja o disco. O comando `npm run backup` exclui esse arquivo e os perfis externos do wacli e do Saldo. As associações da obra, mensagens importadas e conciliações fazem parte do backup. Ao restaurar em outro servidor, reconfigure os serviços e confira os identificadores antes da próxima leitura.

Para [entrar com o ChatGPT](intelligence.md#entrar-com-o-chatgpt), use um navegador na própria máquina do servidor. Faça o login em modo local antes de habilitar o proxy e `CANTEIRO_ORIGIN`. Para renovar a autorização manualmente, desabilite o encaminhamento e execute em modo local com o mesmo diretório de dados. O Canteiro renova sessões autorizadas automaticamente quando necessário.

## Assistente unificado

A tela unificada é opcional. A variável `CANTEIRO_UNIFIED_ASSISTANT` é lida pelo servidor ao iniciar. Deixe-a ausente ou use `0` para manter a interface anterior. Para testar a nova tela sem credenciais, execute `CANTEIRO_UNIFIED_ASSISTANT=1 npm run demo` após a compilação. A demonstração continua sem acesso a provedores externos.

Em uma instalação privada, faça uma [cópia de segurança](#backup-e-recuperação) e teste a restauração antes da atualização. Instale as dependências, compile a interface, pare o serviço e escolha a configuração. Mantenha o mesmo diretório de dados, as credenciais e a origem da instalação. Execute apenas uma instância por banco.

| Configuração | Resultado |
| --- | --- |
| `CANTEIRO_UNIFIED_ASSISTANT=1 npm start` | Nova tela com perguntas e planos locais. Se o ambiente não habilitar o agente, o Pi fica desligado. |
| `CANTEIRO_UNIFIED_ASSISTANT=1 CANTEIRO_AGENT=1 npm start` | Nova tela com acesso aos pedidos manuais do agente, conforme a conta e as permissões por obra. |
| Adicionar `CANTEIRO_AGENT_SCHEDULED=1` à configuração anterior | Libera a opção de [uso após coletas](automation.md#cálculos-do-operador-após-a-coleta). Ainda é preciso configurar a rotina e as permissões de agendamento. |

Recarregue a página após reiniciar. Teste o [modo local](intelligence.md#assistente-unificado) e confira os resultados com os registros de uma semana encerrada. Só depois habilite um cálculo em uma obra, com consentimento e limite de uso. Compare o escopo e os valores dos dois modos antes de ampliar as permissões. A análise convencional com a OpenAI continua com controles próprios.

**Para voltar à interface anterior**, pause novas execuções, confira as pendências e reinicie com `CANTEIRO_UNIFIED_ASSISTANT=0`, mantendo as demais variáveis do serviço. Recarregue a página. As permissões dos novos cálculos são revogadas. Permissões anteriores do operador e lançamentos confirmados são preservados. Se reativar a tela, autorize novamente os cálculos necessários. Desligar também `CANTEIRO_AGENT` tem efeito mais amplo, descrito abaixo.

## Agente opcional

Para importar contratos sem o agente, instale os [leitores de PDF](extraction.md). Para fazer pedidos pelo Pi, consulte [Operador da obra e contratos](operador.md). As permissões por ação são independentes das quatro investigações. O modo de teste vem ligado em cada obra. Ao parar o uso do agente em uma obra, pause também o operador em **Integrações → Permissões por ação**.

O aplicativo continua funcionando sem configurar o agente. O Node mínimo passa a ser 22.19.0. Use a versão de referência acima. O servidor carrega o Pi durante a investigação. O navegador não recebe o SDK nem as credenciais do provedor.

Antes de atualizar uma instalação existente, rode `npm run backup` com a versão anterior e confira a restauração em outro diretório. O primeiro acesso ao banco cria tabelas privadas do agente em uma transação e registra a versão 1 do esquema. A atualização preserva o espaço de trabalho, os comandos e o histórico. Mantenha um único servidor por arquivo.

Para testar manualmente, instale as dependências com `npm ci`, gere a interface com `npm run build` e inicie a instalação privada no mesmo diretório de dados.

```bash
CANTEIRO_AGENT=1 npm start
```

Siga o [roteiro por obra](automation.md#agente-da-obra). Para permitir a opção de agendamento no servidor, defina também `CANTEIRO_AGENT_SCHEDULED=1`. Antes de autorizar a rotina, valide o uso sem supervisão com o provedor e compare o tempo de revisão, erros e custos em um piloto autorizado. Essa opção permite que cada responsável faça a escolha na obra. A demonstração continua bloqueada.

Para interromper as consultas do agente, desative-o em **Integrações** ou reinicie o serviço com `CANTEIRO_AGENT=0`. O servidor invalida as permissões e os resultados temporários. As pendências já importadas e os lançamentos confirmados permanecem. As opções de análise convencional, coleta e arquivos continuam independentes. Para interromper todo uso da OpenAI, desative também a integração. Para pausar buscas agendadas em todas as obras, use **Configurações**.

Os resultados temporários expiram com a evidência mais antiga da seleção. Alterar as permissões do agente, a conta, o modelo ou as regras de origem pode exigir nova autorização e descartar resultados ainda não importados. A limpeza periódica remove métricas e atividades antigas após 90 dias. Registros de importação mantêm o vínculo com a pendência. As cópias feitas por `npm run backup` descartam autorizações do agente, execuções não importadas e resultados temporários. A fila de coleta faz parte do espaço de trabalho e pode conter dados pessoais. Uma restauração exige nova autorização do agente. Cópias anteriores à exclusão de dados têm retenção própria.

## Acesso por celular ou cliente externo

O servidor escuta somente em 127.0.0.1. Para acesso externo, configure um domínio dedicado com TLS e um proxy reverso no mesmo host. Use o servidor persistente. Nunca encaminhe a demonstração. Um exemplo para o Caddy, com o nome do host reservado para ilustração, é o seguinte.

```caddyfile
obras.example.com {
  reverse_proxy 127.0.0.1:4330
}
```

Defina `CANTEIRO_ORIGIN=https://obras.example.com` com o domínio real e forneça `CANTEIRO_PASSWORD` ao serviço. Preserve o cabeçalho Host da requisição original e a origem do navegador. Encaminhe o site inteiro na raiz, incluindo `/api`. Desative cache e registros de corpos, cookies e do cabeçalho `x-canteiro-access`. Permita arquivos de até 12 MiB mais o envelope multipart. Configure o proxy para aguardar as operações externas de até 60 segundos. A aplicação usa cookies administrativos HttpOnly, SameSite Strict e Secure quando configurada para HTTPS.

Valide a senha e uma proposta fictícia em dois dispositivos antes de usar dados reais. O modo externo oferece uma única conta administrativa por instalação. Restrinja o acesso à área administrativa no proxy se o uso exigir controles adicionais. A câmera depende do navegador e das permissões do aparelho.

## Links de cliente

Um link ativo por obra dá acesso ao relatório, aos arquivos publicados e às decisões sobre propostas e alterações. A validade pode variar de 1 a 90 dias. O segredo vem no fragmento do endereço, é mostrado ao administrador na emissão e fica armazenado como hash no servidor. O navegador envia esse segredo em cabeçalho específico. Proteja o link como uma senha, inclusive no histórico e na área de transferência.

Use **Substituir link** ou **Revogar acesso** se houver suspeita de compartilhamento indevido. Alterar o cliente também revoga o acesso. Crie outra obra para um trabalho diferente. Trocar apenas o nome do cliente preserva todo o histórico daquela obra. Revogar o acesso impede novas leituras. Quem já baixou um documento pode conservar a cópia.

## Backup e recuperação

Execute com o mesmo usuário e o mesmo `CANTEIRO_DATA` do servidor persistente.

```bash
npm run backup
npm run backup -- /caminho/privado/para/copias
```

O primeiro comando usa o subdiretório `backups` do diretório de dados. O segundo escolhe outro destino. Cada execução cria uma cópia consistente do SQLite, mesmo com o servidor em execução, confere a integridade e imprime o caminho final. A cópia inclui obras, histórico e anexos. Sessões administrativas e links ativos são descartados da cópia. Preserve também a revisão do código e a configuração do serviço em local seguro. Mantenha uma cópia protegida em outro dispositivo.

Teste a restauração em um diretório novo. Substitua o caminho de exemplo por uma cópia verificada e mantenha o diretório original intacto.

```bash
restore_dir="$(mktemp -d)"
cp /caminho/privado/copia.sqlite "$restore_dir/canteiro.sqlite"
CANTEIRO_DATA="$restore_dir" CANTEIRO_ORIGIN='' PORT=4332 npm start
```

Abra [a restauração local](http://127.0.0.1:4332), confira as obras, o último acerto e alguns anexos. Para colocar a cópia em uso, encerre os processos, aponte o serviço para o diretório restaurado e reinicie. Gere novos links para os clientes. Não misture arquivos SQLite, WAL ou SHM de bancos diferentes.

Antes de atualizar a aplicação, faça um backup e valide a nova versão com uma cópia. Rode `npm ci` e `npm run build` novamente após mudar de revisão.
