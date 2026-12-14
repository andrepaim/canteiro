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
