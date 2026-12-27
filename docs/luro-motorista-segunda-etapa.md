# LuRo Motorista: plano da segunda etapa

Plano registrado em 27/12/2026. Ainda não construído.

## Resumo

O LuRo Motorista é uma página de celular em que o motorista acompanha só o agendamento dele e é avisado quando pode ir para a doca. O link é um só, igual para todos: ele digita a placa e o celular, sem criar conta nem senha.

A recomendação é construir assim:

- **Um sistema separado na tela, ligado ao mesmo banco.** O motorista tem endereço próprio e nunca entra no LuRo WMS. O que a equipe registra no LuRo aparece para ele na hora.
- **Aviso gratuito no próprio celular.** O motorista instala a página como aplicativo e recebe as notificações sem custo por mensagem.
- **A equipe vê se o aviso chegou.** Se o motorista não responder, a tela mostra o telefone para ligar.

O LuRo já guarda quase tudo que o motorista precisa ver. Faltam o nome e o celular dele, a página de entrada e o envio dos avisos.

## Como funciona para o motorista

O motorista entra com a placa e o celular informados no agendamento. A partir daí, cada passo da equipe no LuRo muda a tela dele.


A tela do motorista muda junto com o LuRo (dados de exemplo)\
ABC1D23 · 1. Pendente para carregar · Hoje, 14:00 · No horário · Volumes · 120 · Avaria · 2 volumes · Doca · Na liberação · Como chegar\
ABC1D23 · 2. Liberado · Vá para a Doca 3 · Liberado às 14:20 · Volumes · 120 · Avaria · 2 volumes · Espera · 35 min · Estou indo\
ABC1D23 · 3. Concluído · 120 de 120 · volumes carregados · Espera · 35 min · Carregamento · 1 h 10 min · Avaria · 2 volumes · Ver resumo

| O que acontece no LuRo | O que o motorista vê | Aviso no celular |
| --- | --- | --- |
| Recebe o agendamento | “Pendente para carregar”, com dia, hora, placa, volumes e endereço do terminal | Novo agendamento, se ele já usa o aplicativo |
| Muda a data ou a hora | Novo horário, com o antigo riscado | Horário mudou |
| Registra a chegada | “Você está no terminal. Aguarde ser chamado.” e o tempo de espera | Não precisa |
| Libera com doca | “Liberado. Vá para a Doca 3.” | Toca e vibra, com botão “Estou indo” |
| Libera sem doca | “Liberado. Siga a orientação da equipe.” | Toca e vibra, com botão “Estou indo” |
| Troca a doca | “A doca mudou para a Doca 5.” | Toca e vibra |
| Inicia o carregamento | Quantos volumes já foram carregados | Não precisa |
| Registra avaria na carga | Quantos volumes têm avaria e o botão para ler o termo | Carga com avaria |
| Fecha o carregamento | Resumo final, com volumes e tempos | Carregamento concluído |
| Retém ou cancela | “Procure a equipe do terminal.” | Atenção no carregamento |

Quando a equipe desfaz uma etapa no LuRo, a tela do motorista também volta. Se ele já tinha sido chamado, recebe um aviso para aguardar.

### De onde vem o agendamento

Quem agenda é a transportadora, no sistema da empresa que usar o LuRo. O LuRo só recebe os dados; não terá tela para a transportadora.

Enquanto não houver integração, a equipe cadastra no LuRo como hoje. Esse cadastro continua existindo para testes e para quando a integração parar.

| O que a empresa envia | Para que serve |
| --- | --- |
| Número do agendamento no sistema dela | Achar o mesmo agendamento nos dois sistemas |
| Data e hora | Horário do motorista e cálculo do atraso |
| Placa e celular do motorista | Entrada do motorista na página |
| Nome do motorista, transportadora e tipo de veículo | Identificação |
| Lotes que serão carregados | Volumes, avaria e reserva da carga |
| Mudança ou cancelamento | Atualizar a tela e avisar o motorista |

O LuRo confere antes de aceitar, com as regras que já existem: lote inteiro, liberado pela aduana e sem trava. Se algo não passar, devolve o motivo para o sistema da empresa.

### Como o motorista fica ligado ao agendamento, sem conta

A placa e o celular informados pela transportadora no agendamento fazem o papel da conta. O link é um só, igual para todos os motoristas.

1. A transportadora faz o agendamento e informa a placa do veículo e o celular do motorista.
2. O motorista abre o link único, que pode ficar num cartaz na portaria e com as transportadoras.
3. Ele digita a placa e o celular. Se os dois baterem com um agendamento ativo, a página abre.
4. O primeiro aparelho que entrar fica ligado ao agendamento e recebe os avisos.
5. Na próxima viagem com o mesmo celular, o agendamento novo aparece sozinho.

**O acesso vale assim que o agendamento é feito.** O motorista não precisa esperar chegar ao terminal: entra com a placa e o celular e vê o agendamento como pendente para carregar.

**Se os dados não baterem**, a página pede para conferir com a transportadora. A equipe também consegue corrigir a placa e o celular no LuRo.

| Situação | O que acontece |
| --- | --- |
| Trocou o caminhão | A placa é alterada no agendamento. O motorista continua ligado e vê a placa nova |
| Trocou o motorista | O celular é alterado no agendamento. O aparelho antigo perde o acesso e o novo motorista entra com os dados dele |
| Trocou de aparelho | A equipe autoriza o aparelho novo, e o antigo deixa de receber avisos |
| Mesma placa com dois agendamentos | O motorista vê os dois, se o celular for o mesmo nos dois |
| Outra pessoa tenta entrar | Sem a placa e o celular certos não abre. Depois de 5 erros, a entrada trava por 15 minutos |

A placa sozinha não basta, porque qualquer pessoa lê a placa no caminhão. Por isso o celular é obrigatório no agendamento.

## O que o motorista vê e o que não vê

Ele vê só o que precisa para carregar e ir embora: horário, doca, volumes, avaria e tempos.

**Atraso com o motivo certo.** Conta como atraso depois de 20 minutos do horário marcado. Hoje o LuRo marca logo que a hora passa e não diz de quem é o atraso. Para o motorista, são dois casos:

- **Motorista atrasado:** passaram 20 minutos e a chegada não foi registrada.
- **Terminal atrasado:** ele já chegou, passaram 20 minutos do horário e ainda não foi liberado.

**Tempos mostrados.** Aparecem sempre, só do terminal em que ele tem o agendamento. Os três saem de horários que o LuRo já grava:

- **Espera:** da chegada até a liberação.
- **Carregamento:** do início até o fim.
- **Total no terminal:** da chegada até o fim do carregamento. A saída pela portaria ainda não é registrada.

**Termo de avaria.** Quando houver avaria, o motorista abre o termo inteiro, só para ciência: não assina nem altera nada no celular. O termo em papel continua sendo entregue e assinado como hoje.

**O que fica de fora.** Situação na aduana, posição no armazém e outros veículos. Cliente, BL, contêiner e mercadoria aparecem só dentro do termo de avaria.

## O que o LuRo já tem e o que falta

A maior parte dos dados já existe no banco. O trabalho novo está no acesso do motorista e nos avisos.

| Informação | Situação | O que falta fazer |
| --- | --- | --- |
| Data, hora, placa, transportadora e veículo | Já existe | Nada |
| Quantidade de volumes e quanto já foi carregado | Já existe | Nada |
| Doca, ou liberação sem doca | Já existe | Nada |
| Chegada, liberação, início e fim | Já existe | Nada |
| Avaria e termo de avaria | Já existe | Abrir o termo no celular, só leitura |
| Atraso | Existe em parte | Tolerância de 20 minutos e separar motorista atrasado de terminal atrasado |
| Nome e celular do motorista | Não existe | Campos novos no agendamento |
| Página de entrada, com placa e celular | Não existe | Conferir os dados e ligar o aparelho ao agendamento |
| Avisos enviados, recebidos e respondidos | Não existe | Tabela nova e tela para a equipe |
| Resposta “Estou indo” | Não existe | Botão no aviso e sinal na agenda |
| Endereço do terminal e como chegar | Existe em parte | Botão que abre o mapa |

No LuRo WMS entram três mudanças pequenas: os campos do motorista no agendamento, o botão para autorizar um aparelho novo e um sinal na agenda mostrando se ele entrou, recebeu e respondeu.

## Sistemas parecidos

O projeto mais próximo da ideia é o Pátio Push: chama o motorista para a doca, sem custo por mensagem, e avisa a equipe quando a chamada não chega.

**No mercado**

| Sistema | O que faz para o motorista | Ideia para o LuRo |
| --- | --- | --- |
| [Caminho Ágil, da Santos Brasil](https://sopesp.com.br/2021/09/02/santos-brasil-cria-app-para-caminhoneiros) | Mostra agendamentos, rota e se ele está adiantado, no horário ou atrasado. Aceita aviso de chegada a menos de 1 km | Situação do horário em destaque |
| [Smart Gate, da DP World](https://apps.apple.com/br/app/smart-gate-santos/id6753637837) | Avisa cada etapa, do agendamento à saída. Nota 1,9 na loja da Apple, com queixas de cadastro e de abrir o aplicativo | Avisar cada etapa, mas sem cadastro nem senha |
| [TCP GO, de Paranaguá](https://mundologistica.com.br/noticias/terminal-de-conteineres-de-paranagua-bate-recorde) | QR Code no lugar da guia impressa, aviso de mudança de data e situação do terminal | QR Code para a portaria, numa fase seguinte |
| [SMS do Porto de Paranaguá](https://mundologistica.com.br/noticias/motoristas-recebem-liberacao-de-descarga-por-sms-em-paranagua) | Mensagem quando o terminal libera, e o operador vê se chegou. Sem celular cadastrado, não funciona | Celular obrigatório no agendamento |
| [Ahamove](https://developers.ahamove.com/en/onwheel/dock/dang-tai-quan-ly-lich-hen-dock) | Aviso ao criar o agendamento e ao chegar, com número na fila | Mostrar a posição na fila |
| [Trizy](https://www.trizy.com.br/) | Agendamento com QR Code para pátio e doca e comprovante digital | Comprovante no final |

**No GitHub**

| Projeto | O que tem de útil | Limite |
| --- | --- | --- |
| [Pátio Push](https://github.com/Robmar10/patio-push) | Aviso que se repete até o motorista tocar em “Estou indo”, confirmação de que chegou no celular e alerta para a equipe ligar após 75 segundos | Entrada única por PIN, sem usuários |
| [Docka](https://github.com/raftecgit/docka) | Página do motorista com “Estou a caminho”, “Cheguei”, QR Code e avisos. Guarda a distância, não a localização | Entra por CPF e código de SMS, que tem custo |
| [AgendaDoca](https://github.com/Oseas-Basto/agendadoca) | Fila de avisos e WhatsApp opcional por cliente, com a mesma base técnica do LuRo (Supabase e Vercel) | Sem tela própria para o motorista |
| [Estudo de caso de aplicativo portuário](https://github.com/laismoreira07/driver-app-port-logistics-case-study) | Jornada completa, regras e lista de testes | É só documentação, sem código |

Não encontrei licença de uso no Pátio Push, no Docka nem no AgendaDoca. Servem como referência de ideia; o código não deve ser copiado para um sistema que será vendido.

## Avisos no celular

O aviso do navegador é o canal do projeto. Se ele falhar, a equipe liga para o motorista. O WhatsApp automático fica guardado como ideia e não será feito nesta etapa.

| Canal | Custo por mensagem | Vantagem | Limite |
| --- | --- | --- | --- |
| Aviso do navegador | Sem custo | Toca com o celular bloqueado | No iPhone, só funciona se ele colocar a página na [tela de início](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) (iOS 16.4 ou mais novo) |
| WhatsApp enviado pela equipe | Sem custo | Funciona em qualquer celular | A equipe toca em enviar a cada vez |
| WhatsApp automático, pela API oficial (só ideia) | [R$ 0,035](https://www.socialhub.pro/blog/preco-whatsapp-api-2026-brasil/) | Chega sem instalar nada | Exige conta aprovada; a plataforma pode cobrar à parte |
| Ligação da equipe | Tarifa comum | Resolve quando o resto falha | Depende de alguém ligar |

Com 1.000 carregamentos no mês e 4 avisos em cada um, o WhatsApp automático custaria cerca de R$ 140 por mês, sem contar a plataforma.

Sem internet no celular, nenhum aviso chega. Por isso a agenda mostra três sinais para a equipe: **enviado**, **chegou no celular** e **respondeu**. Se não houver resposta em pouco mais de um minuto, aparece o botão de ligar.

### A página instalada como aplicativo

O projeto começa pela página instalada. Assim, o próprio aplicativo envia a notificação para o aparelho, sem custo por mensagem e sem depender do WhatsApp. O motorista só precisa permitir as notificações na primeira vez.

Os dois jeitos avaliados:

- **Instalar a própria página como aplicativo.** O link abre a página e um botão “Instalar” coloca o ícone no celular. Não passa por loja, atualiza sozinho e aproveita tudo o que já está neste plano.
- **Aplicativo completo para baixar.** No Android, dá para baixar direto pelo link, mas o Google passou a cobrar [identificação de quem publica](https://bitcritiq.com/android-sideloading-developer-verification/), e a regra ainda está mudando. No iPhone, o caminho é a loja de aplicativos.

O aplicativo completo só entra se os avisos falharem nos testes com celulares de verdade. Quem não quiser instalar continua usando a página pelo link, mas pode não receber o aviso.

## Segurança, dados pessoais e a lei das 5 horas

O motorista só consulta o agendamento dele e responde “Estou indo”. Ele não altera nada da operação.

- **Entrada:** link único, com placa e celular. O acesso termina 24 horas depois do fim do carregamento, ou na hora se o agendamento for cancelado.
- **Separação:** o endereço do motorista tem consultas próprias e limite de tentativas. Não usa o login do LuRo WMS.
- **Dados pessoais:** guardar só nome e celular, com prazo para apagar. Não pedir CPF, CNH, foto nem localização na primeira versão. O jurídico precisa validar o prazo e o texto de privacidade.
- **Nome do terminal:** vem do cadastro “Dados do terminal”, sem empresa fixa no código.

**O termo de avaria mostra dados do cliente.** Quem souber a placa e o celular do motorista consegue abrir o termo. Por isso ele só abre no aparelho já ligado ao agendamento e fecha junto com o acesso, 24 horas depois do fim.

**A hora da chegada tem valor legal.** A [Lei 11.442, art. 11](https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/lei/l11442.htm) dá 5 horas para carga e descarga, contadas da chegada. Depois disso, o transportador tem direito a um valor por tonelada e por hora, hoje de [R$ 2,50](https://filazero.net/blog/como-calcular-estadia-de-caminhao/). Embarcador e destinatário também devem informar a hora de chegada, sob risco de multa de até 5% do valor da carga.

O tempo de espera vai aparecer para o motorista. Isso dá transparência, mas também pode virar prova, então a chegada precisa ser registrada na hora certa. O jurídico deve dizer como a regra se aplica a um terminal alfandegado.

## Ordem de construção

Cada fase já serve sozinha e só vai para produção depois de testada e aprovada.

1. **Acompanhar.** Nome e celular no agendamento, link único com entrada por placa e celular, cartaz com QR Code e a página com horário, doca, volumes, tempos, termo de avaria e atraso com tolerância de 20 minutos.
2. **Avisar.** Página instalada como aplicativo, com aviso quando liberar, trocar a doca, mudar o horário, houver avaria e concluir. Botão “Estou indo” e sinais na agenda da equipe.
3. **Receber da empresa.** Entrada dos agendamentos vindos do sistema da empresa, com conferência e resposta de aceito ou recusado. Depende de saber qual sistema o comprador usa.
4. **Completar.** Resumo final em PDF, posição na fila, QR Code para a portaria e aviso de chegada pelo próprio motorista.

A fase 2 precisa de teste com celulares de verdade: Samsung, Motorola ou Xiaomi e iPhone, com a tela bloqueada e sem internet.

## Decisões

Tudo o que a fase 1 precisa já está decidido.

| Assunto | Decisão |
| --- | --- |
| Link | Um só, igual para todos, com entrada por placa e celular |
| Quem agenda | A transportadora, no sistema da empresa. O LuRo recebe os dados |
| Atraso | Depois de 20 minutos |
| Tempo de espera | Aparece sempre, do terminal do agendamento |
| Termo de avaria | Inteiro, só para ciência |
| Operação atendida | Só carregamento |
| WhatsApp automático | Fica como ideia, não será feito |
| Aplicativo | Começar pela página instalada |

**Ainda em aberto, sem travar o começo:**

- [ ] Os 20 minutos valem também para a TV e a tela inicial do LuRo? Sugestão: sim, para a equipe e o motorista verem o mesmo atraso.
- [ ] Qual sistema a empresa compradora usa e como ele envia os dados? Só dá para fechar a fase 3 com essa resposta.
