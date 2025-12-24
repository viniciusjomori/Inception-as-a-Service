#!/bin/bash
set -e

echo "[INSTALL DOCKER CLI]"
apt install -y docker.io

echo "[INSTALL NODEJS 22]"
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

echo "[INSTALL AWS CDK v2]"
npm install -g aws-cdk n
n 22.13.1

echo "[INSTALL WIREGUARD]"
apt install -y wireguard wireguard-tools

echo "[GENERATE WIREGUARD KEYS]"
wg genkey | tee /etc/wireguard/server_private.key | wg pubkey > /etc/wireguard/server_public.key
chmod 600 /etc/wireguard/server_private.key

echo "[CONFIGURE WIREGUARD]"
cat << EOF > /etc/wireguard/wg0.conf
[Interface]
Address = 10.10.0.1/24
ListenPort = 51820
PrivateKey = SERVER_PRIVATE_KEY_PLACEHOLDER
SaveConfig = true

${PEER_BLOCKS}

EOF

sed -i "s|SERVER_PRIVATE_KEY_PLACEHOLDER|$(cat /etc/wireguard/server_private.key)|" /etc/wireguard/wg0.conf
chmod 600 /etc/wireguard/wg0.conf

echo "[ENABLE WIREGUARD]"
systemctl enable wg-quick@wg0
systemctl start wg-quick@wg0

echo "[INSTALL CODE SERVER]"
sudo -u ubuntu HOME=/home/ubuntu bash -lc 'curl -fsSL https://code-server.dev/install.sh | sh'

echo "[CONFIG CODE-SERVER]"
mkdir -p /home/ubuntu/.config/code-server
cat << EOF > /home/ubuntu/.config/code-server/config.yaml
bind-addr: 0.0.0.0:8080
auth: password
password: ${CODE_SERVER_PASSWORD}
cert: false
EOF

chown -R ubuntu:ubuntu /home/ubuntu/.config

echo "[ENABLE CODE SERVER]"
systemctl enable --now code-server@ubuntu

echo "[INSTALL GIT]"
apt install -y git
git config --system user.name "${GIT_USERNAME}"
git config --system user.email "${GIT_EMAIL}"

echo "[CREATE SSH KEY]"
apt install -y openssh-client
USER=ubuntu
HOME_DIR=/home/$USER

mkdir -p $HOME_DIR/.ssh
chmod 700 $HOME_DIR/.ssh
chown -R $USER:$USER $HOME_DIR/.ssh

sudo -u $USER ssh-keygen -t ed25519 \
  -C "${GIT_EMAIL}" \
  -f $HOME_DIR/.ssh/id_ed25519 \
  -N ""

chmod 600 $HOME_DIR/.ssh/id_ed25519
chmod 644 $HOME_DIR/.ssh/id_ed25519.pub
chown -R $USER:$USER $HOME_DIR/.ssh