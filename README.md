# FA — Rede Social

Projeto inicial de uma rede social de música e vídeos, preparado para editar no **Spck Editor** e funcionar como site responsivo e PWA instalável.

## Funcionalidades incluídas

- Registo e login com email e palavra-passe (Firebase Authentication).
- Feed público em tempo real (Cloud Firestore).
- Publicações de texto, áudio e vídeo.
- Upload para Firebase Storage.
- Gostos, comentários e biblioteca de conteúdos guardados.
- Pesquisa e filtros de música/vídeo.
- Downloads ativados para ficheiros que o autor disponibiliza.
- Layout responsivo e base PWA para instalação no Android/iOS compatível.

## 1. Abrir no Spck Editor

1. Descompacta `FA_Rede_Social.zip`.
2. No Spck Editor, abre/importa a pasta `FA_Rede_Social`.
3. Mantém a estrutura de pastas e ficheiros.
4. Não abras o `index.html` como ficheiro local `file://`: os módulos Firebase precisam de servidor HTTP/HTTPS.

## 2. Criar e configurar o Firebase

1. Vai a https://console.firebase.google.com/ e cria um projeto chamado, por exemplo, `fa-rede-social`.
2. Adiciona uma aplicação Web e copia o objeto de configuração.
3. Abre `firebase-config.js` e substitui todos os valores de exemplo pelos valores reais do teu projeto.
4. Em **Authentication > Sign-in method**, ativa **Email/Password**.
5. Em **Firestore Database**, cria uma base de dados.
6. Em **Storage**, ativa o armazenamento.
7. Publica as regras de `firestore.rules` no separador Firestore > Rules.
8. Publica as regras de `storage.rules` no separador Storage > Rules.

> O Firebase pode pedir para associar um plano de faturação para ativar Storage, conforme as condições atuais da tua conta/região. Define alertas de orçamento e limites.

## 3. Executar

Usa a pré-visualização/servidor do Spck Editor ou publica os ficheiros num alojamento HTTPS estático, como Firebase Hosting. Para o Firebase Hosting, instala e configura a Firebase CLI num computador e publica a pasta do projeto.

A PWA e o Service Worker funcionam em HTTPS ou localhost. Para instalar no Android, abre o endereço publicado no Chrome e escolhe **Instalar aplicação** ou **Adicionar ao ecrã principal**.

## 4. Regras e segurança — importante antes de lançar

As regras incluídas são um ponto de partida. Antes de abrir ao público:
- Acrescenta validação mais rigorosa de campos, tamanho, MIME type e propriedade dos conteúdos.
- Considera uma coleção própria para comentários em vez de guardar todos num array do documento.
- Implementa moderação, denúncia, bloqueio, limites de upload e proteção contra spam.
- Não guardes palavras-passe na Firestore. O Firebase Authentication trata do login.
- As regras atuais permitem leitura pública dos posts e ficheiros enviados. Não publiques dados pessoais ou conteúdos privados.
- Os links de download só devem ser usados para conteúdos que o autor tem direito de distribuir. O site não deve contornar DRM nem restrições de outras plataformas.
- O download HTML é uma indicação ao navegador; em alguns dispositivos o ficheiro pode abrir numa nova aba em vez de ser guardado diretamente.

## 5. Limites desta primeira versão

Esta é uma primeira versão funcional de base, não uma plataforma de produção completa. Ainda não inclui chat privado, notificações push, seguidores, playlists avançadas, painel de administração, denúncia/moderação nem monetização. Essas funcionalidades podem ser acrescentadas em fases seguintes.

## Estrutura

```text
FA_Rede_Social/
├── index.html
├── style.css
├── app.js
├── firebase-config.js
├── manifest.json
├── sw.js
├── firestore.rules
├── storage.rules
├── README.md
└── assets/
    └── fa-icon.svg
```
