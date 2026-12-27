# Criador TK — Papoca 3D (servidor)

Servidor do jogo Papoca 3D: serve o jogo, a página de baixar o APK e um painel privado com contagem de entradas/downloads.

## Rotas

- `/` — jogo
- `/baixar` — página de download do APK
- `/baixar/Papoca3D-CriadorTK.apk` — APK (conta download)
- `/painel` — painel privado do dono (senha na variável `TK_ADMIN_PASS`)
- `/api/health` — teste do servidor

## Rodar

```bash
npm start
```

Local: instala com `npm install` se necessário e roda com `PORT=8787 node server.js`.

## Deploy no Render

1. Cria um Web Service conectado a este repositório.
2. Build Command: `npm install`
3. Start Command: `npm start`
4. Variável de ambiente: `TK_ADMIN_PASS` = sua senha.
5. Se o Render detectar o `Dockerfile`, também funciona deixar no automático.

Depois que o Render der a URL pública, o APK precisa ser regravado apontando pra essa URL fixa para contar aberturas do app instalado.

## Dados

Os contadores ficam em `data/store.json` em tempo de execução. Em planos com filesystem efêmero, os dados podem zerar em novo deploy/reinício; para persistir, usar disco/volume ou banco de dados.
