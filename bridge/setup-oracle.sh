#!/usr/bin/env bash
set -e

echo "🚀 Preparando servidor Oracle Cloud (Ubuntu) para o Meu Assessor..."

# 1. Atualiza pacotes e instala Node.js 22 LTS + Git
sudo apt-get update -y
sudo apt-get install -y curl git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# 2. Instala PM2 globalmente (mantém o WhatsApp rodando 24h mesmo se reiniciar)
sudo npm install -g pm2

# 3. Instala dependências do projeto (se já estiver dentro da pasta do repo)
if [ -f "package.json" ]; then
  npm install --omit=dev
  pm2 start bridge/whatsapp-qr.mjs --name "meu-assessor-wpp"
  pm2 save
  echo "✅ Conector iniciado no PM2!"
  echo "👉 Para ver o QR Code no terminal, rode: pm2 logs meu-assessor-wpp"
  echo "👉 Para iniciar automaticamente ao reiniciar o servidor, rode o comando que aparecer em: pm2 startup"
else
  echo "⚠️ Rode este script dentro da pasta do repositório clonado."
fi
