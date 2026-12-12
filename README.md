# Sonoplastia — controle de mídia para o culto

App web (HTML/CSS/JS puro + Firebase Firestore + GitHub Pages) em que o operador de som controla vídeos do YouTube e a tela de projeção reage em tempo real.

## Arquivos
| Arquivo | Para quê |
|---|---|
| index.html + app.js | Painel do operador (roteiro, favoritos, categorias, volume, planejamento) e lógica da projeção |
| projecao.html | Tela limpa de projeção (fica aberta no projetor) |
| config.html | Modos (remoto / estendida / duplicada), categorias, sair da sala |
| login.html | Entrada por código da sala |
| admin.html | Criar/ativar/desativar salas (login Google do admin) |
| planejamento.html | Página pública para a equipe de louvor sugerir músicas |
| firebase-config.js | Credenciais do Firebase (preencher) |
| manifest.json + icon-*.png + favicon-* | PWA e ícones |
| evento-offline.html | Modo Evento 100% offline (vídeos locais) |
| playlist.js | Ordem do evento offline (gerado pelo botão Exportar) |
| Abrir Evento.bat | Abre o modo evento como aplicativo (Windows) |

## Antes de publicar, preencher
- firebase-config.js: credenciais do projeto Firebase.
- app.js e planejamento.html: YOUTUBE_API_KEY (YouTube Data API v3).
- admin.html: e-mail(s) em ADMINS_AUTORIZADOS.

## Estrutura do Firestore
- salas_permitidas/{codigo}: nome, ativa, criadaEm
- salas/{codigo}/roteiro | favoritos
- salas/{codigo}/config/app (modo, volume) e config/categorias (lista)
- salas/{codigo}/planejamento/{AAAA-MM-DD}/musicas

## Atualizar no GitHub Pages
Se o navegador mostrar versão antiga: apagar o arquivo no GitHub, enviar de novo e usar Ctrl+Shift+R.

## Modo Evento offline
1. Pasta: evento-offline.html, playlist.js, videos/, Abrir Evento.bat.
2. Em casa: importar os vídeos, montar períodos e ordem, clicar em Exportar ordem.
3. No evento: copiar a pasta e abrir pelo .bat. Clicar uma vez na janela de projeção para liberar o som; duplo clique para tela cheia.

## Ideias futuras
Domínio próprio / portal de apps, publicação na Play Store (TWA), logo na tela de projeção ociosa, vários eventos no modo offline.
