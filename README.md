# ⇅ Transferir

Página simples (HTML + JavaScript, sem instalar nada) para passar **arquivos** (Excel, ZIP, PDF...) e **textos**
de um computador para outro usando o Supabase. Roda direto no **GitHub Pages**.

- Arraste o arquivo, clique para escolher ou dê **Ctrl+V**: ele sobe e já aparece no outro computador na hora.
- No outro computador, **um clique em Baixar**. Cada item mostra a **data e hora em que foi enviado** e tem o botão **Apagar**.
- Texto: cole no campo e aperte **Ctrl+Enter** (ou dê Ctrl+V em qualquer lugar da página). No outro lado, **Copiar**.
- Tudo é **apagado automaticamente depois de 30 dias** (muda em ⚙: 1, 7, 15, 30 ou 90 dias). A limpeza roda quando o site é aberto.
- Em ⚙ dá para ligar **apagar logo depois de baixar** e há o botão **Apagar tudo agora**.
- Uma **barra mostra o espaço usado e livre** do 1 GB do plano gratuito.
- Login com e-mail e senha **uma vez por computador** (fica salvo). Sem login, ninguém vê seus arquivos.

## Configuração (uma vez só)

### 1. Supabase
1. No projeto do Supabase, abra **SQL Editor → New query**, cole todo o conteúdo de
   [`supabase/setup.sql`](supabase/setup.sql) e clique em **Run**.
2. Crie o seu usuário: **Authentication → Users → Add user → Create new user**
   (coloque e-mail e senha e marque **Auto Confirm User**).
3. (Recomendado) Em **Authentication → Sign In / Providers → Email**, desligue **Allow new users to sign up**,
   para ninguém mais conseguir criar conta.

### 2. Chaves
Em **Project Settings → API**, copie a **Project URL** e a chave **anon / publishable** e cole em
[`js/config.js`](js/config.js).

> A chave **anon** pode ficar pública no GitHub: quem protege os dados é o login + as regras do `setup.sql`.
> **Nunca** coloque a chave `service_role` / `secret`.

### 3. GitHub Pages
1. Crie um repositório e envie estes arquivos.
2. No repositório: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
3. Em 1 ou 2 minutos o site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.
   Salve nos favoritos dos dois computadores.

## Testar no próprio computador
Precisa abrir por um servidor (não funciona clicando duas vezes no `index.html`):

```powershell
python -m http.server 8080
```
e abra `http://localhost:8080`.

## Limites do plano gratuito do Supabase
- Arquivo de até **50 MB** cada (planos pagos permitem mais).
- 1 GB de armazenamento no total — por isso a limpeza automática.

## Estrutura
```
index.html          página
css/estilo.css      visual (claro/escuro automático)
js/config.js        URL e chave anon do Supabase
js/app.js           lógica (envio, download, cópia, tempo real, limpeza)
supabase/setup.sql  tabela, bucket e regras de acesso
```
