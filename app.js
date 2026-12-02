import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, BUCKET } from "./config.js";

// ---------------------------------------------------------------------
// Atalhos
// ---------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const mostrar = (el, sim = true) => el.classList.toggle("oculto", !sim);

const configurado =
  SUPABASE_URL.startsWith("http") && SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.startsWith("COLE_");

if (!configurado) {
  mostrar($("tela-config"));
  throw new Error("Configure config.js");
}

const URL_BASE = SUPABASE_URL.replace(/\/+$/, "");
const sb = createClient(URL_BASE, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

// ---------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------
const itens = new Map(); // id -> item
let usuario = null;
let canal = null;

const opcoes = {
  get apagarAoBaixar() { return localStorage.getItem("op-apagar") === "1"; },
  set apagarAoBaixar(v) { localStorage.setItem("op-apagar", v ? "1" : "0"); },
  get horas() { return Number(localStorage.getItem("op-horas-v2") || 720); }, // 30 dias
  set horas(v) { localStorage.setItem("op-horas-v2", String(v)); },
};

// ---------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------
function avisar(msg) {
  const el = $("aviso");
  el.textContent = msg;
  el.classList.add("visivel");
  clearTimeout(avisar._t);
  avisar._t = setTimeout(() => el.classList.remove("visivel"), 2200);
}

function tamanhoLegivel(b) {
  if (b == null) return "";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(i ? 1 : 0).replace(".", ",")} ${u[i]}`;
}

function expiraEm(data) {
  const fim = new Date(data).getTime() + opcoes.horas * 3600e3;
  const min = Math.max(0, Math.round((fim - Date.now()) / 60000));
  if (min >= 2880) return `apaga em ${Math.floor(min / 1440)} dias`;
  return min >= 60 ? `apaga em ${Math.floor(min / 60)} h` : `apaga em ${min} min`;
}

function dataHora(data) {
  return new Date(data).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

// Plano gratuito do Supabase: 1 GB de armazenamento
const LIMITE_BYTES = 1024 ** 3;

function desenharEspaco() {
  let usado = 0;
  for (const i of itens.values()) usado += i.tamanho || (i.conteudo?.length ?? 0);
  const frac = Math.min(1, usado / LIMITE_BYTES);
  const livre = Math.max(0, LIMITE_BYTES - usado);
  $("espaco-texto").textContent =
    `${tamanhoLegivel(usado)} usados · ${tamanhoLegivel(livre)} livres de 1 GB (${(frac * 100).toFixed(1).replace(".", ",")}%)`;
  $("espaco-barra").style.width = `${Math.max(frac * 100, usado ? 0.5 : 0)}%`;
  const barra = $("espaco-barra").parentElement;
  barra.classList.toggle("alerta", frac >= 0.7 && frac < 0.9);
  barra.classList.toggle("cheia", frac >= 0.9);
}

function nomeSeguro(nome) {
  return nome
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^\w.\-]+/g, "_")
    .slice(-120) || "arquivo";
}

function codificarCaminho(caminho) {
  return caminho.split("/").map(encodeURIComponent).join("/");
}

function tipoIcone(item) {
  if (item.tipo === "texto") return ["texto", "TXT"];
  const ext = (item.nome.split(".").pop() || "").toLowerCase();
  if (["xlsx", "xls", "xlsm", "xlsb", "csv"].includes(ext)) return ["excel", ext.toUpperCase()];
  if (["zip", "rar", "7z", "gz", "tar"].includes(ext)) return ["zip", ext.toUpperCase()];
  if (ext === "pdf") return ["pdf", "PDF"];
  return ["", (ext || "ARQ").slice(0, 4).toUpperCase()];
}

async function token() {
  const { data } = await sb.auth.getSession();
  return data.session?.access_token;
}

// Requisição com barra de progresso (o supabase-js não mostra progresso)
function xhrComProgresso({ metodo, url, corpo, tipoResposta, aoProgredir }) {
  return new Promise(async (resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(metodo, url);
    xhr.setRequestHeader("Authorization", `Bearer ${await token()}`);
    xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
    if (tipoResposta) xhr.responseType = tipoResposta;
    const alvo = metodo === "GET" ? xhr : xhr.upload;
    alvo.onprogress = (e) => e.lengthComputable && aoProgredir?.(e.loaded / e.total);
    xhr.onload = async () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.response);
      let msg = `Erro ${xhr.status}`;
      try {
        const txt = xhr.response instanceof Blob ? await xhr.response.text() : xhr.responseText;
        msg = JSON.parse(txt).message || msg;
      } catch {}
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Falha de rede"));
    xhr.send(corpo ?? null);
  });
}

function criarBarra(titulo) {
  const el = document.createElement("div");
  el.className = "cartao progresso";
  el.innerHTML = `<div class="linha"><span class="t"></span><span class="p">0%</span></div><div class="barra"><div></div></div>`;
  el.querySelector(".t").textContent = titulo;
  $("envios").prepend(el);
  return {
    definir(frac) {
      const p = Math.round(frac * 100);
      el.querySelector(".p").textContent = `${p}%`;
      el.querySelector(".barra > div").style.width = `${p}%`;
    },
    fechar() { el.remove(); },
  };
}

// ---------------------------------------------------------------------
// Enviar
// ---------------------------------------------------------------------
async function enviarArquivos(lista) {
  for (const arquivo of lista) await enviarArquivo(arquivo);
}

async function enviarArquivo(arquivo) {
  const id4 = Math.random().toString(36).slice(2, 8);
  const caminho = `${usuario.id}/${Date.now()}-${id4}-${nomeSeguro(arquivo.name)}`;
  const barra = criarBarra(`Enviando ${arquivo.name}`);

  try {
    const form = new FormData();
    form.append("cacheControl", "3600");
    form.append("", arquivo);

    await xhrComProgresso({
      metodo: "POST",
      url: `${URL_BASE}/storage/v1/object/${BUCKET}/${codificarCaminho(caminho)}`,
      corpo: form,
      aoProgredir: barra.definir,
    });

    const { data, error } = await sb
      .from("itens")
      .insert({ tipo: "arquivo", nome: arquivo.name, caminho, tamanho: arquivo.size })
      .select()
      .single();

    if (error) {
      await sb.storage.from(BUCKET).remove([caminho]);
      throw error;
    }
    adicionar(data);
    avisar(`✓ ${arquivo.name} enviado`);
  } catch (e) {
    console.error(e);
    avisar(`Erro ao enviar ${arquivo.name}: ${e.message}`);
  } finally {
    barra.fechar();
  }
}

async function enviarTexto(texto) {
  texto = texto.trim() ? texto : "";
  if (!texto) return;
  const { data, error } = await sb
    .from("itens")
    .insert({ tipo: "texto", conteudo: texto })
    .select()
    .single();
  if (error) return avisar(`Erro: ${error.message}`);
  adicionar(data);
  avisar("✓ Texto enviado");
}

// ---------------------------------------------------------------------
// Baixar / copiar / apagar
// ---------------------------------------------------------------------
async function baixar(item, botao) {
  botao.disabled = true;
  const barra = criarBarra(`Baixando ${item.nome}`);
  try {
    const blob = await xhrComProgresso({
      metodo: "GET",
      url: `${URL_BASE}/storage/v1/object/authenticated/${BUCKET}/${codificarCaminho(item.caminho)}`,
      tipoResposta: "blob",
      aoProgredir: barra.definir,
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = item.nome;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);

    if (opcoes.apagarAoBaixar) {
      await apagar(item, true);
      avisar("✓ Baixado e apagado da nuvem");
    } else {
      avisar("✓ Baixado");
    }
  } catch (e) {
    console.error(e);
    avisar(`Erro ao baixar: ${e.message}`);
  } finally {
    barra.fechar();
    botao.disabled = false;
  }
}

async function copiar(item) {
  try {
    await navigator.clipboard.writeText(item.conteudo);
    avisar("✓ Copiado");
  } catch {
    // Alternativa para navegadores sem permissão de área de transferência
    const t = document.createElement("textarea");
    t.value = item.conteudo;
    document.body.appendChild(t);
    t.select();
    document.execCommand("copy");
    t.remove();
    avisar("✓ Copiado");
  }
}

async function apagar(item, silencioso = false) {
  if (item.tipo === "arquivo" && item.caminho) {
    await sb.storage.from(BUCKET).remove([item.caminho]);
  }
  const { error } = await sb.from("itens").delete().eq("id", item.id);
  if (error) return avisar(`Erro: ${error.message}`);
  remover(item.id);
  if (!silencioso) avisar("Apagado");
}

async function apagarVarios(lista) {
  if (!lista.length) return;
  const caminhos = lista.filter((i) => i.caminho).map((i) => i.caminho);
  for (let i = 0; i < caminhos.length; i += 100) {
    await sb.storage.from(BUCKET).remove(caminhos.slice(i, i + 100));
  }
  const ids = lista.map((i) => i.id);
  await sb.from("itens").delete().in("id", ids);
  ids.forEach(remover);
}

async function limparExpirados() {
  const limite = new Date(Date.now() - opcoes.horas * 3600e3).toISOString();
  const { data, error } = await sb.from("itens").select("id, caminho").lt("criado_em", limite);
  if (!error && data?.length) await apagarVarios(data);
}

// ---------------------------------------------------------------------
// Lista
// ---------------------------------------------------------------------
function adicionar(item) {
  itens.set(item.id, item);
  desenhar();
}

function remover(id) {
  itens.delete(id);
  desenhar();
}

async function carregar() {
  await limparExpirados();
  const { data, error } = await sb
    .from("itens")
    .select("*")
    .order("criado_em", { ascending: false });
  if (error) return avisar(`Erro: ${error.message}`);
  itens.clear();
  data.forEach((i) => itens.set(i.id, i));
  desenhar();
}

function desenhar() {
  const ul = $("lista");
  ul.innerHTML = "";
  const ordenados = [...itens.values()].sort((a, b) => new Date(b.criado_em) - new Date(a.criado_em));

  for (const item of ordenados) {
    const li = document.createElement("li");
    li.className = "item";

    const [classe, rotulo] = tipoIcone(item);
    const icone = document.createElement("div");
    icone.className = `item-icone ${classe}`;
    icone.textContent = rotulo;

    const corpo = document.createElement("div");
    corpo.className = "item-corpo";
    const info = document.createElement("div");
    info.className = "item-info";

    const acoes = document.createElement("div");
    acoes.className = "item-acoes";

    if (item.tipo === "texto") {
      const txt = document.createElement("div");
      txt.className = "item-texto";
      txt.textContent = item.conteudo;
      txt.title = "Clique para ver tudo";
      txt.onclick = () => txt.classList.toggle("aberto");
      corpo.appendChild(txt);
      info.textContent = `${item.conteudo.length} caracteres · enviado em ${dataHora(item.criado_em)} · ${expiraEm(item.criado_em)}`;

      const b = document.createElement("button");
      b.className = "botao primario pequeno";
      b.textContent = "Copiar";
      b.onclick = () => copiar(item);
      acoes.appendChild(b);
    } else {
      const nome = document.createElement("div");
      nome.className = "item-nome";
      nome.textContent = item.nome;
      nome.title = item.nome;
      corpo.appendChild(nome);
      info.textContent = `${tamanhoLegivel(item.tamanho)} · enviado em ${dataHora(item.criado_em)} · ${expiraEm(item.criado_em)}`;

      const b = document.createElement("button");
      b.className = "botao primario pequeno";
      b.textContent = "Baixar";
      b.onclick = () => baixar(item, b);
      acoes.appendChild(b);
    }
    corpo.appendChild(info);

    const lixo = document.createElement("button");
    lixo.className = "botao lixeira";
    lixo.title = "Apagar da nuvem";
    lixo.textContent = "Apagar";
    lixo.onclick = () => {
      const nome = item.tipo === "texto" ? "este texto" : `"${item.nome}"`;
      if (confirm(`Apagar ${nome} da nuvem?`)) apagar(item);
    };
    acoes.appendChild(lixo);

    li.append(icone, corpo, acoes);
    ul.appendChild(li);
  }

  desenharEspaco();
  mostrar($("vazio"), ordenados.length === 0);
  $("contador").textContent = ordenados.length ? `${ordenados.length} ${ordenados.length === 1 ? "item" : "itens"}` : "";
}

// ---------------------------------------------------------------------
// Tempo real
// ---------------------------------------------------------------------
function assinarTempoReal() {
  if (canal) sb.removeChannel(canal);
  canal = sb
    .channel("itens-" + usuario.id)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "itens" }, (p) => {
      if (!itens.has(p.new.id)) {
        adicionar(p.new);
        avisar(p.new.tipo === "texto" ? "Novo texto chegou" : `Chegou: ${p.new.nome}`);
      }
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "itens" }, (p) => {
      if (p.old?.id) remover(p.old.id);
    })
    .subscribe((status) => $("status-ao-vivo").classList.toggle("ativo", status === "SUBSCRIBED"));
}

// ---------------------------------------------------------------------
// Telas e eventos
// ---------------------------------------------------------------------
async function entrouNoApp(user) {
  if (usuario?.id === user.id) return;
  usuario = user;
  mostrar($("tela-login"), false);
  mostrar($("tela-app"));
  await carregar();
  assinarTempoReal();
}

function saiuDoApp() {
  usuario = null;
  if (canal) sb.removeChannel(canal);
  itens.clear();
  mostrar($("tela-app"), false);
  mostrar($("tela-login"));
}

$("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-erro").textContent = "";
  const { error } = await sb.auth.signInWithPassword({
    email: $("login-email").value.trim(),
    password: $("login-senha").value,
  });
  if (error) $("login-erro").textContent = "E-mail ou senha incorretos.";
  else localStorage.setItem("ultimo-email", $("login-email").value.trim());
});
$("login-email").value = localStorage.getItem("ultimo-email") || "";

$("btn-sair").onclick = () => sb.auth.signOut();

// Opções
$("btn-config").onclick = () => $("painel-opcoes").classList.toggle("oculto");
$("op-apagar-ao-baixar").checked = opcoes.apagarAoBaixar;
$("op-apagar-ao-baixar").onchange = (e) => (opcoes.apagarAoBaixar = e.target.checked);
$("op-horas").value = String(opcoes.horas);
$("op-horas").onchange = async (e) => {
  opcoes.horas = Number(e.target.value);
  await limparExpirados();
  desenhar();
};
$("btn-limpar-tudo").onclick = async () => {
  if (!itens.size || !confirm("Apagar todos os arquivos e textos da nuvem?")) return;
  await apagarVarios([...itens.values()]);
  avisar("Tudo apagado");
};

// Arquivos: clique, arrastar e soltar
const zona = $("zona-arquivo");
const input = $("input-arquivo");
zona.onclick = () => input.click();
zona.onkeydown = (e) => (e.key === "Enter" || e.key === " ") && input.click();
input.onchange = () => { enviarArquivos([...input.files]); input.value = ""; };

let contadorArraste = 0;
window.addEventListener("dragenter", (e) => {
  if (!usuario || !e.dataTransfer?.types.includes("Files")) return;
  contadorArraste++;
  zona.classList.add("arrastando");
});
window.addEventListener("dragleave", () => {
  if (--contadorArraste <= 0) { contadorArraste = 0; zona.classList.remove("arrastando"); }
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  contadorArraste = 0;
  zona.classList.remove("arrastando");
  if (usuario && e.dataTransfer?.files.length) enviarArquivos([...e.dataTransfer.files]);
});

// Texto
const campo = $("campo-texto");
async function enviarCampo() {
  if (!campo.value.trim()) return campo.focus();
  const t = campo.value;
  campo.value = "";
  await enviarTexto(t);
}
$("btn-enviar-texto").onclick = enviarCampo;
campo.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviarCampo(); }
});

// Ctrl+V em qualquer lugar da página: arquivo → envia; texto → envia direto
document.addEventListener("paste", (e) => {
  if (!usuario) return;
  const arquivos = [...(e.clipboardData?.files || [])];
  if (arquivos.length) {
    e.preventDefault();
    enviarArquivos(arquivos);
    return;
  }
  const emCampo = ["TEXTAREA", "INPUT"].includes(document.activeElement?.tagName);
  if (emCampo) return; // deixa colar normalmente no campo
  const texto = e.clipboardData?.getData("text");
  if (texto?.trim()) { e.preventDefault(); enviarTexto(texto); }
});

// Atualiza ao voltar para a aba e a cada minuto (tempos e expiração)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && usuario) carregar();
});
setInterval(() => { if (usuario) { limparExpirados(); desenhar(); } }, 60_000);

// Sessão
sb.auth.onAuthStateChange((evento, sessao) => {
  if (sessao?.user) setTimeout(() => entrouNoApp(sessao.user), 0);
  else if (evento === "SIGNED_OUT" || evento === "INITIAL_SESSION") saiuDoApp();
});
