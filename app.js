// =============================================================================
// app.js — Lógica Central do Sonoplastia App
// VERSÃO ESTÁVEL — base para implementações futuras
// =============================================================================

import { db } from "./firebase-config.js";

const APP_VERSAO = "20261213c";
console.log("Sonoplastia versão", APP_VERSAO);
document.addEventListener("DOMContentLoaded", () => {
  const el = document.getElementById("versao-app");
  if (el) el.textContent = "v" + APP_VERSAO;
});

import {
  collection,
  query,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  setDoc,
  getDoc,
  deleteDoc,
  doc,
  serverTimestamp,
  writeBatch,
  getDocs,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
// =============================================================================
// CONSTANTES E SALA
// =============================================================================

// Lê o código da sala salvo no login
const _codigoSala = localStorage.getItem("sonoplastia_sala") || "default";

// Prefixo das coleções — tudo isolado por sala
const COLECAO_ROTEIRO   = `salas/${_codigoSala}/roteiro`;
const COLECAO_FAVORITOS = `salas/${_codigoSala}/favoritos`;
const COLECAO_CONFIG    = `salas/${_codigoSala}/config`;

// ⚠️ Substitua pelo valor da sua chave da YouTube Data API v3
const YOUTUBE_API_KEY = "AIzaSyCEiaokNZ4R3DWeuaxXaJ5Ia5x8jqgrzgk";

/** Bloqueia re-renderização durante drag-and-drop */
let _arrastando = false;
let _favoritosIds   = new Set();
let _favoritosCache = [];

const roteiroQuery = query(
  collection(db, COLECAO_ROTEIRO),
  orderBy("ordem", "asc")
);

// =============================================================================
// DETECÇÃO DE PÁGINA
// =============================================================================

const isOperador = document.getElementById("roteiro-list") !== null;
const isProjecao = document.getElementById("projecao-container") !== null;

// Expõe atualizarVolume globalmente para o slider HTML poder chamar
// (precisa estar antes do iniciarOperador)
window.atualizarVolume = atualizarVolume;

if (isOperador) iniciarOperador();
if (isProjecao)  iniciarProjecao();

// =============================================================================
//   MÓDULO: PAINEL DO OPERADOR (index.html)
// =============================================================================

// ---------------------------------------------------------------------------
// Modo de operação atual (lido do Firestore — config/app)
// Padrão: 'estendida' enquanto não carrega
// ---------------------------------------------------------------------------
let _modoAtual = "estendida";

function iniciarOperador() {
  window.abrirProjecao          = abrirProjecao;
  window.pararTudo              = pararTudo;
  window.mostrarLogo            = mostrarLogo;
  window.alternarImagem         = alternarImagem;
  window.adicionarYoutube       = adicionarYoutube;
  window.atualizarVolume        = atualizarVolume;
  window.colarLink              = colarLink;
  window.abrirYoutube           = abrirYoutube;
  window.toggleFavoritos        = toggleFavoritos;
  window.adicionarFavAoRoteiro  = adicionarFavAoRoteiro;
  window.removerFavorito        = removerFavorito;
  window.onCategoriaChange      = onCategoriaChange;
  window.abrirConvocacao        = abrirConvocacao;
  window.fecharConvocacao       = fecharConvocacao;
  window.gerarConvocacao        = gerarConvocacao;
  window.copiarConvocacao       = copiarConvocacao;
  window.carregarPlanejamento   = carregarPlanejamento;
  window.importarPlanejamento   = importarPlanejamento;
  window.togglePlanejamento     = togglePlanejamento;

  // Mostra seção de planejamento e define data padrão
  const secao = document.getElementById("secao-planejamento");
  if (secao) {
    secao.style.display = "block";
    const hoje = new Date();
    const yyyy = hoje.getFullYear();
    const mm   = String(hoje.getMonth() + 1).padStart(2, "0");
    const dd   = String(hoje.getDate()).padStart(2, "0");
    const inputData = document.getElementById("plan-data");
    if (inputData) inputData.value = `${yyyy}-${mm}-${dd}`;
  }

  // Carrega categorias do Firestore para o select
  _carregarCategorias();

  // Escuta o modo de operação em tempo real
  const docConfig = doc(db, COLECAO_CONFIG, "app");
  onSnapshot(docConfig, (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();

    // Imagem da projeção oculta (só o som)?
    _imagemOculta = !!data.ocultarImagem;
    _atualizarBotaoImagem();

    // Atualiza modo
    _modoAtual = data.modo || "estendida";
    _atualizarUIpelomodo(_modoAtual);

    // Sincroniza o slider com o volume salvo
    const vol = data.volume !== undefined ? data.volume : 100;
    const slider = document.getElementById("volume-slider");
    const label  = document.getElementById("volume-valor");
    if (slider) slider.value = vol;
    if (label)  label.textContent = `${vol}%`;
  });

  // Escuta favoritos em tempo real para colorir estrelas e renderizar painel
  onSnapshot(collection(db, COLECAO_FAVORITOS), (snap) => {
    _favoritosIds = new Set();
    _favoritosCache = [];
    snap.forEach((d) => {
      _favoritosIds.add(d.id);
      _favoritosCache.push({ id: d.id, ...d.data() });
    });

    // Atualiza contador no botão
    const badge = document.getElementById("favoritos-count");
    if (badge) {
      badge.textContent = _favoritosCache.length;
      badge.classList.toggle("visivel", _favoritosCache.length > 0);
    }

    // Re-renderiza painel de favoritos se estiver aberto
    _renderizarFavoritos();

    // Re-renderiza lista para atualizar estrelas
    const listEl = document.getElementById("roteiro-list");
    if (listEl && listEl._itensCache) {
      _renderizarLista(listEl, listEl._itensCache);
    }
  });

  _escutarRoteiro();
}

// Atualiza o botão "Abrir Projetor" conforme o modo
function _atualizarUIpelomodo(modo) {
  const btn = document.getElementById("btn-projetor");
  if (!btn) return;

  if (modo === "remoto") {
    // No modo remoto o botão de projetor não faz sentido — esconde
    btn.style.display = "none";
  } else {
    btn.style.display = "";
  }
}

// ---------------------------------------------------------------------------
// Escuta em tempo real o roteiro no Firestore
// ---------------------------------------------------------------------------
function _escutarRoteiro() {
  const listEl    = document.getElementById("roteiro-list");
  const countEl   = document.getElementById("item-count");
  const nowPlayEl = document.getElementById("now-playing-title");
  const statusDot = document.getElementById("firebase-status-dot");
  const statusLbl = document.getElementById("firebase-status-label");

  onSnapshot(
    roteiroQuery,
    (snapshot) => {
      statusDot.classList.add("online");
      statusLbl.textContent = "Conectado";

      const itens = [];
      snapshot.forEach((d) => itens.push({ id: d.id, ...d.data() }));

      countEl.textContent = `${itens.length} item${itens.length !== 1 ? "s" : ""}`;

      const tocando = itens.find((i) => i.status === "tocando");
      const _ativo = itens.find((i) => i.status === "tocando" || i.status === "preparado");
      _itemAtivoId = _ativo ? _ativo.id : null;
      if (tocando) {
        nowPlayEl.classList.remove("now-playing-idle");
        nowPlayEl.textContent = tocando.titulo;
      } else {
        nowPlayEl.classList.add("now-playing-idle");
        nowPlayEl.textContent = "Nenhum item ativo";
      }

      // Não re-renderiza durante drag-and-drop
      if (_arrastando) return;

      _renderizarLista(listEl, itens);
      listEl._itensCache = itens;
    },
    (error) => {
      console.error("Firestore error:", error);
      statusDot.classList.remove("online");
      statusLbl.textContent = "Erro de conexão";
      showToast("Erro ao conectar ao Firebase.", "error");
    }
  );
}

// ---------------------------------------------------------------------------
// Renderiza os cards do roteiro
// ---------------------------------------------------------------------------
function _renderizarLista(container, itens) {
  container.innerHTML = "";

  if (itens.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🎚️</div>
        <div class="empty-title">Roteiro Vazio</div>
        <div class="empty-sub">Adicione itens usando o painel lateral.</div>
      </div>`;
    return;
  }

  itens.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = `roteiro-item ${item.status !== "parado" ? item.status : ""}`;
    card.dataset.tipo = item.tipo;
    card.dataset.id   = item.id;

    const tipoLabel = {
      youtube: "YouTube",
      audio:   "Áudio",
      video:   "Vídeo",
    }[item.tipo] || item.tipo;

    const isFavorito  = _favoritosIds.has(item.id);
    const isTocando   = item.status === "tocando";
    const isPreparado = item.status === "preparado";

    const _svg = (p, s = 17) =>
      `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
    const icStar  = _svg('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>');
    const icBack  = _svg('<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/>');
    const icTrash = _svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>');
    const icCheck = _svg('<circle cx="12" cy="12" r="9"/><polyline points="8 12 11 15 16 9"/>', 16);
    const icPlay  = _svg('<polygon points="6 3 20 12 6 21 6 3"/>', 16);
    const icPause = _svg('<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>', 16);

    const chip = isTocando
      ? '<span class="item-chip item-chip--tocando">Tocando</span>'
      : isPreparado
        ? '<span class="item-chip item-chip--preparado">Preparado</span>'
        : "";

    card.innerHTML = `
      <span class="item-grip" aria-hidden="true">⋮⋮</span>
      <div class="item-ordem">${index + 1}</div>

      <div class="item-info">
        <div class="item-titulo">${_escapeHtml(item.titulo)}</div>
        <div class="item-meta">
          <span class="item-tipo">${tipoLabel}</span>
          ${chip}
        </div>
      </div>

      <div class="item-actions">
        <button
          class="ui-iconbtn ${isFavorito ? "on" : ""}"
          title="${isFavorito ? "Remover dos favoritos" : "Salvar nos favoritos"}"
          onclick="salvarFavorito('${item.id}')"
        >${icStar}</button>

        <button
          class="ui-iconbtn ${isTocando || isPreparado ? "" : "oculto"}"
          title="Reiniciar do início"
          onclick="reiniciarItem('${item.id}')"
        >${icBack}</button>

        ${!isTocando && !isPreparado ? `
        <button class="ui-btn ui-btn--sm" title="Mostrar na tela sem tocar" onclick="prepararItem('${item.id}')">
          ${icCheck}Preparar
        </button>` : ""}

        <button
          class="ui-btn ui-btn--sm ${isTocando ? "ui-btn--danger-o" : "ui-btn--primary"}"
          onclick="togglePlay('${item.id}', '${item.status}')"
        >${isTocando ? icPause + "Pausar" : icPlay + "Play"}</button>

        <button class="ui-iconbtn ui-iconbtn--del" title="Remover" onclick="removerItem('${item.id}')">${icTrash}</button>
      </div>`;

    container.appendChild(card);
  });

  window.prepararItem   = prepararItem;
  window.togglePlay     = togglePlay;
  window.removerItem    = removerItem;
  window.salvarFavorito = salvarFavorito;
  window.reiniciarItem  = reiniciarItem;

  // Inicializa o drag-and-drop após renderizar
  _inicializarSortable(container, itens);
}

// ---------------------------------------------------------------------------
// Inicializa o Sortable na lista do roteiro
// ---------------------------------------------------------------------------
function _inicializarSortable(container, itens) {
  // Destrói instância anterior se existir
  if (container._sortable) container._sortable.destroy();

  if (typeof Sortable === "undefined") return;

  container._sortable = new Sortable(container, {
    animation:        200,
    ghostClass:       "sortable-ghost",
    chosenClass:      "sortable-chosen",
    delay:            150,
    delayOnTouchOnly: true,

    onStart: () => {
      _arrastando = true;  // pausa o onSnapshot
    },

    onEnd: async (evt) => {
      // Recalcula a nova ordem baseada na posição dos cards
      const cards = [...container.querySelectorAll(".roteiro-item")];
      const batch  = writeBatch(db);

      cards.forEach((card, novaOrdem) => {
        const id = card.dataset.id;
        if (id) {
          batch.update(doc(db, COLECAO_ROTEIRO, id), { ordem: novaOrdem });
        }
      });

      try {
        await batch.commit();
        showToast("Ordem atualizada!", "success");
      } catch (e) {
        console.error(e);
        showToast("Erro ao salvar nova ordem.", "error");
      } finally {
        // Retoma re-renderização após salvar
        setTimeout(() => { _arrastando = false; }, 500);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Ações de controle de itens
// ---------------------------------------------------------------------------

async function prepararItem(itemId) {
  try {
    await _pararTodosExceto(itemId);
    await updateDoc(doc(db, COLECAO_ROTEIRO, itemId), { status: "preparado" });
    showToast("Item preparado na tela do projetor.", "info");
  } catch (e) {
    console.error(e);
    showToast("Erro ao preparar item.", "error");
  }
}

async function togglePlay(itemId, statusAtual) {
  try {
    if (statusAtual === "tocando") {
      // Pausar — igual em todos os modos
      await updateDoc(doc(db, COLECAO_ROTEIRO, itemId), { status: "preparado" });
      showToast("Pausado.", "info");

    } else {
      // Play — comportamento depende do modo
      await _pararTodosExceto(itemId);

      if (_modoAtual === "remoto") {
        // Modo Remoto: só envia o comando, não abre janela nenhuma
        await updateDoc(doc(db, COLECAO_ROTEIRO, itemId), { status: "tocando" });
        showToast("▶ Reproduzindo! (Modo Remoto)", "success");

      } else if (_modoAtual === "duplicada") {
        // Modo Duplicada: abre a janela PRIMEIRO, aguarda carregar, depois dá play
        if (!_janelaProjecao || _janelaProjecao.closed) {
          // Abre a janela
          abrirProjecao();
          showToast("▶ Abrindo projetor…", "success");
          // Aguarda 3 segundos para a janela e o YouTube carregarem
          setTimeout(async () => {
            await updateDoc(doc(db, COLECAO_ROTEIRO, itemId), { status: "tocando" });
          }, 3000);
        } else {
          // Janela já aberta — dá play direto
          await updateDoc(doc(db, COLECAO_ROTEIRO, itemId), { status: "tocando" });
          showToast("▶ Reproduzindo!", "success");
        }

      } else {
        // Modo Estendida: só envia o comando
        await updateDoc(doc(db, COLECAO_ROTEIRO, itemId), { status: "tocando" });
        showToast("▶ Reproduzindo!", "success");
      }
    }
  } catch (e) {
    console.error(e);
    showToast("Erro ao controlar reprodução.", "error");
  }
}

async function removerItem(itemId) {
  if (!confirm("Remover este item do roteiro?")) return;
  try {
    await deleteDoc(doc(db, COLECAO_ROTEIRO, itemId));
    showToast("Item removido.", "info");
  } catch (e) {
    console.error(e);
    showToast("Erro ao remover item.", "error");
  }
}

// ---------------------------------------------------------------------------
// Painel flutuante de favoritos
// ---------------------------------------------------------------------------
function toggleFavoritos() {
  const painel = document.getElementById("favoritos-painel");
  if (!painel) return;
  painel.classList.toggle("aberto");
  _renderizarFavoritos();
}

function _renderizarFavoritos() {
  const lista = document.getElementById("favoritos-lista");
  if (!lista) return;

  if (_favoritosCache.length === 0) {
    lista.innerHTML = `<span class="favoritos-vazio">Nenhum favorito salvo ainda. Clique em ☆ em um item do roteiro.</span>`;
    return;
  }

  lista.innerHTML = _favoritosCache.map(fav => `
    <div class="favorito-chip">
      <span class="favorito-chip-nome">★ ${_escapeHtml(fav.titulo)}</span>
      <button class="favorito-chip-add" onclick="adicionarFavAoRoteiro('${fav.id}')">
        + Roteiro
      </button>
      <button class="favorito-chip-rem" onclick="removerFavorito('${fav.id}')" title="Remover dos favoritos">
        ×
      </button>
    </div>
  `).join("");
}

async function adicionarFavAoRoteiro(favId) {
  try {
    const fav = _favoritosCache.find(f => f.id === favId);
    if (!fav) return;

    const snapshot  = await getDocs(roteiroQuery);
    const proxOrdem = snapshot.size;

    await addDoc(collection(db, COLECAO_ROTEIRO), {
      titulo:    fav.titulo,
      tipo:      fav.tipo,
      url:       fav.url,
      status:    "parado",
      ordem:     proxOrdem,
      criadoEm:  serverTimestamp(),
    });

    showToast(`"${fav.titulo}" adicionado ao roteiro!`, "success");

    // Fecha o painel após adicionar
    const painel = document.getElementById("favoritos-painel");
    if (painel) painel.classList.remove("aberto");

  } catch (e) {
    console.error(e);
    showToast("Erro ao adicionar favorito ao roteiro.", "error");
  }
}

// ---------------------------------------------------------------------------
// Reinicia o vídeo do início
// ---------------------------------------------------------------------------
async function reiniciarItem(itemId) {
  try {
    // Usa um campo especial "reiniciar" como trigger para a projeção
    await updateDoc(doc(db, COLECAO_ROTEIRO, itemId), {
      reiniciar: Date.now(), // timestamp único força o onSnapshot a disparar
      status: "tocando",
    });
    showToast("⏮ Reiniciando do início…", "info");
  } catch (e) {
    console.error(e);
    showToast("Erro ao reiniciar.", "error");
  }
}
// ---------------------------------------------------------------------------
async function salvarFavorito(itemId) {
  try {
    const favRef = doc(db, COLECAO_FAVORITOS, itemId);

    if (_favoritosIds.has(itemId)) {
      // Já é favorito → remove
      await deleteDoc(favRef);
      showToast("Removido dos favoritos.", "info");
    } else {
      // Não é favorito → busca os dados do item e salva
      const itemSnap = await getDoc(doc(db, COLECAO_ROTEIRO, itemId));
      if (!itemSnap.exists()) return;
      const { titulo, tipo, url } = itemSnap.data();

      await setDoc(favRef, {
        titulo,
        tipo,
        url,
        savedAt: serverTimestamp(),
      });
      showToast(`"${titulo}" salvo nos favoritos! ★`, "success");
    }
  } catch (e) {
    console.error(e);
    showToast("Erro ao atualizar favoritos.", "error");
  }
}

// Imagem da projeção: oculta/mostra sem parar o som
let _imagemOculta = false;
let _itemAtivoId  = null;

function _atualizarBotaoImagem() {
  const btn = document.getElementById("btn-imagem");
  const txt = document.getElementById("btn-imagem-txt");
  if (!btn || !txt) return;
  btn.classList.toggle("ativo", _imagemOculta);
  btn.setAttribute("aria-pressed", _imagemOculta ? "true" : "false");
}

async function alternarImagem() {
  try {
    await setDoc(doc(db, COLECAO_CONFIG, "app"), { ocultarImagem: !_imagemOculta }, { merge: true });
    showToast(!_imagemOculta ? "Imagem oculta: o som continua." : "Imagem visível na projeção.", "info");
  } catch (e) {
    console.error(e);
    showToast("Erro ao alterar a imagem da projeção.", "error");
  }
}

// Tela preta: para tudo e deixa a projeção totalmente preta
async function pararTudo() { return _pararEMostrar("preta"); }

// Logo: para tudo e mostra a imagem da igreja na projeção
async function mostrarLogo() { return _pararEMostrar("logo"); }

async function _pararEMostrar(tela) {
  try {
    const snapshot = await getDocs(roteiroQuery);
    const batch    = writeBatch(db);
    snapshot.forEach((d) => {
      if (d.data().status !== "parado") {
        batch.update(doc(db, COLECAO_ROTEIRO, d.id), { status: "parado" });
      }
    });
    await batch.commit();
    await setDoc(doc(db, COLECAO_CONFIG, "app"), { tela, ocultarImagem: false }, { merge: true });
    showToast(tela === "logo" ? "Projetor mostrando a logo da igreja." : "Tela do projetor preta.", "info");
  } catch (e) {
    console.error(e);
    showToast("Erro ao parar tudo.", "error");
  }
}

// ---------------------------------------------------------------------------
// Cola o link e busca o título automaticamente via YouTube Data API
// ---------------------------------------------------------------------------
async function colarLink() {
  try {
    const texto = await navigator.clipboard.readText();
    const campoUrl    = document.getElementById("yt-url");
    const campoTitulo = document.getElementById("yt-titulo");
    if (!campoUrl) return;

    campoUrl.value = texto;
    showToast("Link colado! Buscando título…", "info");

    // Extrai o ID do vídeo e busca o título
    const videoId = _extrairVideoId(texto);
    if (videoId && YOUTUBE_API_KEY !== "COLE_SUA_CHAVE_AQUI") {
      const titulo = await _buscarTituloYoutube(videoId);
      if (titulo && campoTitulo && !campoTitulo.value) {
        campoTitulo.value = titulo;
        showToast(`Título encontrado: "${titulo}"`, "success");
      }
    }
  } catch (e) {
    showToast("Permita o acesso à área de transferência.", "error");
  }
}

// Busca o título do vídeo na YouTube Data API
async function _buscarTituloYoutube(videoId) {
  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${videoId}&key=${YOUTUBE_API_KEY}`;
    const resp = await fetch(url);
    const data = await resp.json();
    if (data.items && data.items.length > 0) {
      return data.items[0].snippet.title;
    }
    return null;
  } catch (e) {
    console.error("Erro ao buscar título:", e);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Abre o YouTube no navegador (sem popup bloqueado)
// ---------------------------------------------------------------------------
function abrirYoutube() {
  window.open("https://www.youtube.com", "_blank", "noopener");
}

// ---------------------------------------------------------------------------
// Remover favorito diretamente do painel
// ---------------------------------------------------------------------------
async function removerFavorito(favId) {
  try {
    await deleteDoc(doc(db, COLECAO_FAVORITOS, favId));
    showToast("Removido dos favoritos.", "info");
  } catch (e) {
    console.error(e);
    showToast("Erro ao remover favorito.", "error");
  }
}

// ---------------------------------------------------------------------------
async function atualizarVolume(valor) {
  // Atualiza o label visualmente em tempo real
  const label = document.getElementById("volume-valor");
  if (label) label.textContent = `${valor}%`;

  // Salva no Firestore (debounce de 300ms para não salvar a cada pixel)
  clearTimeout(atualizarVolume._timer);
  atualizarVolume._timer = setTimeout(async () => {
    try {
      await setDoc(
        doc(db, COLECAO_CONFIG, "app"),
        { volume: parseInt(valor) },
        { merge: true }
      );
    } catch (e) {
      console.error("Erro ao salvar volume:", e);
    }
  }, 300);
}

async function _pararTodosExceto(exceptId) {
  // Ao iniciar OUTRO item, a imagem volta a aparecer (a próxima música pode ter letra)
  if (_imagemOculta && exceptId !== _itemAtivoId) {
    setDoc(doc(db, COLECAO_CONFIG, "app"), { ocultarImagem: false }, { merge: true }).catch(() => {});
  }
  const snapshot = await getDocs(roteiroQuery);
  const batch    = writeBatch(db);
  snapshot.forEach((d) => {
    if (d.id !== exceptId && d.data().status !== "parado") {
      batch.update(doc(db, COLECAO_ROTEIRO, d.id), { status: "parado" });
    }
  });
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Planejamento da Equipe de Louvor
// ---------------------------------------------------------------------------
let _musicasPlanejadas  = [];
let _planejamentoAberto = false;

function togglePlanejamento() {
  _planejamentoAberto = !_planejamentoAberto;
  const conteudo = document.getElementById("plan-conteudo");
  const chip     = document.getElementById("plan-chip");
  if (!conteudo) return;

  if (_planejamentoAberto) {
    conteudo.style.display = "block";
    const inputData = document.getElementById("plan-data");
    if (inputData && inputData.value) carregarPlanejamento(inputData.value);
  } else {
    conteudo.style.display = "none";
  }
  _atualizarChip();
}

function _atualizarChip() {
  const chip  = document.getElementById("plan-chip");
  if (!chip) return;
  const count = _musicasPlanejadas.length;
  const texto = count > 0 ? `${count} música${count > 1 ? "s" : ""} ` : "— ";
  chip.textContent = texto + (_planejamentoAberto ? "▲" : "▼");
}

async function carregarPlanejamento(dataStr) {
  const lista   = document.getElementById("plan-lista");
  const btnImp  = document.getElementById("btn-importar");
  if (!lista || !dataStr) return;

  lista.innerHTML = `<div style="font-size:11px; color:var(--text-muted); text-align:center; padding:12px 0;">Carregando…</div>`;

  try {
    const colRef = collection(db, `salas/${_codigoSala}/planejamento/${dataStr}/musicas`);
    const snap   = await getDocs(query(colRef, orderBy("criadoEm", "asc")));

    if (snap.empty) {
      _musicasPlanejadas = [];
      btnImp.style.display = "none";
      lista.innerHTML = `<div style="font-size:11px; color:var(--text-dim); font-style:italic; text-align:center; padding:12px 0;">Nenhuma música planejada para esta data.</div>`;
      return;
    }

    _musicasPlanejadas = [];
    snap.forEach(d => _musicasPlanejadas.push({ id: d.id, ...d.data() }));
    _atualizarChip();

    lista.innerHTML = _musicasPlanejadas.map(m => `
      <div style="display:flex; align-items:center; gap:8px; padding:8px 0; border-bottom:1px solid var(--border);">
        <img src="https://img.youtube.com/vi/${m.videoId || ''}/mqdefault.jpg"
             style="width:48px; height:34px; border-radius:4px; object-fit:cover; background:var(--bg-deep);"
             onerror="this.style.display='none'" />
        <div style="flex:1; overflow:hidden;">
          <div style="font-size:11px; font-weight:600; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ${_escapeHtml(m.titulo || "Sem título")}
          </div>
          ${m.nome ? `<div style="font-size:10px; color:var(--accent);">👤 ${_escapeHtml(m.nome)}</div>` : ""}
        </div>
      </div>
    `).join("");

    // Remove borda do último
    lista.lastElementChild && (lista.lastElementChild.style.borderBottom = "none");
    btnImp.style.display = "block";

  } catch (e) {
    console.error(e);
    lista.innerHTML = `<div style="font-size:11px; color:var(--red); text-align:center; padding:12px 0;">Erro ao carregar planejamento.</div>`;
  }
}

async function importarPlanejamento() {
  if (!_musicasPlanejadas.length) {
    showToast("Nenhuma música para importar.", "error");
    return;
  }

  const btnImp = document.getElementById("btn-importar");
  btnImp.textContent = "Importando…";
  btnImp.disabled    = true;

  try {
    const snapshot  = await getDocs(roteiroQuery);
    let   proxOrdem = snapshot.size;
    const batch     = writeBatch(db);

    _musicasPlanejadas.forEach((m) => {
      const novoRef = doc(collection(db, COLECAO_ROTEIRO));
      batch.set(novoRef, {
        titulo:    m.titulo || "Música da Equipe de Louvor",
        tipo:      "youtube",
        url:       m.link,
        status:    "parado",
        ordem:     proxOrdem++,
        criadoEm:  serverTimestamp(),
      });
    });

    await batch.commit();
    showToast(`${_musicasPlanejadas.length} música(s) importada(s) para o roteiro! ✅`, "success");
  } catch (e) {
    console.error(e);
    showToast("Erro ao importar. Tente novamente.", "error");
  } finally {
    btnImp.textContent = "⬇ Importar para o Roteiro";
    btnImp.disabled    = false;
  }
}

// ---------------------------------------------------------------------------
// Convocação da Equipe de Louvor
// ---------------------------------------------------------------------------
function abrirConvocacao() {
  const modal = document.getElementById("modal-convocacao");
  if (!modal) return;
  modal.style.display = "flex";

  // Define a data padrão para hoje
  const hoje = new Date();
  const yyyy = hoje.getFullYear();
  const mm   = String(hoje.getMonth() + 1).padStart(2, "0");
  const dd   = String(hoje.getDate()).padStart(2, "0");
  document.getElementById("conv-data").value = `${yyyy}-${mm}-${dd}`;
  document.getElementById("conv-resultado").style.display = "none";
}

function fecharConvocacao() {
  const modal = document.getElementById("modal-convocacao");
  if (modal) modal.style.display = "none";
}

function gerarConvocacao() {
  const dataInput = document.getElementById("conv-data").value;
  if (!dataInput) { showToast("Selecione a data do culto.", "error"); return; }

  const sala    = localStorage.getItem("sonoplastia_sala") || "";
  const salaNome = localStorage.getItem("sonoplastia_sala_nome") || sala;

  // Formata a data
  const [ano, mes, dia] = dataInput.split("-");
  const dataObj  = new Date(ano, mes - 1, dia);
  const dataFmt  = dataObj.toLocaleDateString("pt-BR", {
    weekday: "long", day: "numeric", month: "long"
  }).replace(/^\w/, c => c.toUpperCase());

  // Monta o link
  const baseUrl = `${window.location.origin}${window.location.pathname.replace("index.html", "")}`;
  const link    = `${baseUrl}planejamento.html?sala=${sala}&culto=${dataInput}`;

  // Monta a mensagem
  const mensagem =
`🎵 *Planejamento do Culto — ${dataFmt}*

Equipe de Louvor, acessem o link abaixo e adicionem as músicas que planejam usar no culto:

${link}

_"Tudo o que fizerem, façam de todo o coração, como para o Senhor."_
— Colossenses 3:23 🙏`;

  document.getElementById("conv-mensagem").value = mensagem;
  document.getElementById("conv-resultado").style.display = "flex";
}

async function copiarConvocacao() {
  const mensagem = document.getElementById("conv-mensagem").value;
  try {
    await navigator.clipboard.writeText(mensagem);
    showToast("Mensagem copiada! Cole no WhatsApp. ✅", "success");
    fecharConvocacao();
  } catch (e) {
    showToast("Erro ao copiar. Selecione e copie manualmente.", "error");
  }
}

// ---------------------------------------------------------------------------
// Categorias do Roteiro
// ---------------------------------------------------------------------------
async function _carregarCategorias() {
  const select = document.getElementById("yt-categoria");
  if (!select) return;

  try {
    const snap = await getDoc(doc(db, COLECAO_CONFIG, "categorias"));
    const lista = snap.exists() ? (snap.data().lista || []) : [
      "Música Especial", "Louvor Congregacional", "Hino do Serviço",
      "Adoração Infantil", "Ofertório", "Provai e Vede", "Informativo"
    ];

    select.innerHTML = `
      <option value="">Selecione uma categoria…</option>
      ${lista.map(c => `<option value="${_escapeHtml(c)}">${_escapeHtml(c)}</option>`).join("")}
      <option value="__livre__">✏️ Digitar livremente…</option>
    `;
  } catch (e) {
    console.error("Erro ao carregar categorias:", e);
    select.innerHTML = `<option value="__livre__">✏️ Digitar livremente…</option>`;
  }
}

// Mostra/esconde campos conforme seleção
function onCategoriaChange(valor) {
  const campoLivre   = document.getElementById("yt-titulo");
  const campoDetalhe = document.getElementById("yt-detalhe");
  if (!campoLivre || !campoDetalhe) return;

  if (valor === "__livre__") {
    // Modo livre: esconde detalhe, mostra campo livre
    campoDetalhe.style.display = "none";
    campoDetalhe.value         = "";
    campoLivre.style.display   = "block";
    campoLivre.focus();
  } else {
    // Categoria selecionada: mostra detalhe, esconde campo livre
    campoDetalhe.style.display = "block";
    campoLivre.style.display   = "none";
    campoLivre.value           = "";
    campoDetalhe.focus();
  }
}
// ---------------------------------------------------------------------------
async function adicionarYoutube() {
  const select     = document.getElementById("yt-categoria");
  const campoLivre = document.getElementById("yt-titulo");
  const url        = document.getElementById("yt-url").value.trim();

  // Define o título conforme a seleção
  let tituloBase = "";
  if (select && select.value === "__livre__") {
    tituloBase = campoLivre ? campoLivre.value.trim() : "";
  } else if (select && select.value) {
    const detalhe = document.getElementById("yt-detalhe")?.value.trim();
    tituloBase = detalhe ? `${select.value} — ${detalhe}` : select.value;
  } else if (campoLivre) {
    tituloBase = campoLivre.value.trim();
  }

  if (!tituloBase) {
    showToast("Selecione uma categoria ou digite um título.", "error");
    return;
  }

  if (!url) {
    showToast("Cole a URL do YouTube.", "error");
    return;
  }

  if (!url.includes("youtube.com") && !url.includes("youtu.be")) {
    showToast("URL inválida. Use um link do YouTube.", "error");
    return;
  }

  try {
    const snapshot  = await getDocs(roteiroQuery);
    const proxOrdem = snapshot.size;

    // Conta repetições para numerar automaticamente
    let contador = 0;
    snapshot.forEach((d) => {
      const t = d.data().titulo || "";
      if (t === tituloBase || t.match(new RegExp(`^${tituloBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d+$`))) {
        contador++;
      }
    });

    const titulo = contador === 0 ? tituloBase : `${tituloBase} ${contador + 1}`;

    await addDoc(collection(db, COLECAO_ROTEIRO), {
      titulo,
      tipo:     "youtube",
      url,
      status:   "parado",
      ordem:    proxOrdem,
      criadoEm: serverTimestamp(),
    });

    // Limpa os campos
    if (select)     { select.value = ""; }
    if (campoLivre) { campoLivre.value = ""; campoLivre.style.display = "none"; }
    const campoDetalhe = document.getElementById("yt-detalhe");
    if (campoDetalhe) { campoDetalhe.value = ""; }
    document.getElementById("yt-url").value = "";
    showToast(`"${titulo}" adicionado ao roteiro!`, "success");
  } catch (e) {
    console.error(e);
    showToast("Erro ao adicionar item.", "error");
  }
}

// Referência à janela do projetor
let _janelaProjecao = null;

function abrirProjecao() {
  if (_janelaProjecao && !_janelaProjecao.closed) {
    _janelaProjecao.focus();
    return;
  }
  _janelaProjecao = window.open(
    "projecao.html",
    "ProjecaoSonoplastia",
    "toolbar=no,location=no,status=no,menubar=no"
  );
}

// =============================================================================
//   MÓDULO: TELA DE PROJEÇÃO (projecao.html)
// =============================================================================

function iniciarProjecao() {
  let ytPlayer    = null;
  let ytReady     = false;
  let ytUrlAtual  = null;
  let itemAtualId = null;
  let reiniciarAtual = null;

  const tag = document.createElement("script");
  tag.src   = "https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);

  window.onYouTubeIframeAPIReady = () => {
    ytPlayer = new YT.Player("youtube-player", {
      width:  "100%",
      height: "100%",
      playerVars: {
        autoplay:       1,
        controls:       1, // Controles nativos do YouTube ativados
        modestbranding: 1,
        rel:            0,
        iv_load_policy: 3,
        fs:             1, // Botão de tela cheia ativado
        enablejsapi:    1,
        origin:         window.location.origin,
      },
      events: {
        onReady: () => { ytReady = true; },
      },
    });
  };

  // -----------------------------------------------------------------------
  // Escuta o volume do Firestore e aplica nos players
  // -----------------------------------------------------------------------
  const docConfigProjecao = doc(db, COLECAO_CONFIG, "app");
  onSnapshot(docConfigProjecao, (snap) => {
    if (!snap.exists()) return;
    // Tela de espera: "logo" (padrão) ou "preta"
    document.body.dataset.tela = snap.data().tela === "preta" ? "preta" : "logo";
    document.body.dataset.oculta = snap.data().ocultarImagem ? "1" : "0";
    const vol = snap.data().volume !== undefined ? snap.data().volume / 100 : 1;

    // Aplica no YouTube
    if (ytReady && ytPlayer && ytPlayer.setVolume) {
      ytPlayer.setVolume(vol * 100);
    }

    // Aplica no áudio
    const audioEl = document.getElementById("audio-player");
    if (audioEl) audioEl.volume = vol;

    // Aplica no vídeo
    const videoEl = document.getElementById("video-player");
    if (videoEl) videoEl.volume = vol;
  });

  // -----------------------------------------------------------------------
  // Escuta o roteiro no Firestore
  // -----------------------------------------------------------------------
  onSnapshot(roteiroQuery, (snapshot) => {
    let itemAtivo = null;
    snapshot.forEach((d) => {
      const data = d.data();
      if (data.status === "tocando" || data.status === "preparado") {
        itemAtivo = { id: d.id, ...data };
      }
    });

    if (!itemAtivo) {
      _limparTela(ytPlayer, ytReady);
      itemAtualId    = null;
      reiniciarAtual = null;
      return;
    }

    const { id, tipo, url, status, reiniciar } = itemAtivo;
    const mudouItem    = id !== itemAtualId;
    const deveReiniciar = reiniciar && reiniciar !== reiniciarAtual;

    itemAtualId    = id;
    reiniciarAtual = reiniciar;

    if (tipo === "youtube") {
      _controlarYoutube({ ytPlayer, ytReady, url, status, mudouItem, deveReiniciar, ytUrlAtual,
        setYtUrl: (u) => { ytUrlAtual = u; } });
    } else if (tipo === "audio") {
      _controlarAudio({ url, status, mudouItem, deveReiniciar });
    } else if (tipo === "video") {
      _controlarVideo({ url, status, mudouItem, deveReiniciar });
    }
  });
}

// ---------------------------------------------------------------------------
// Controle YouTube na Projeção
// ---------------------------------------------------------------------------
function _controlarYoutube({ ytPlayer, ytReady, url, status, mudouItem, deveReiniciar, ytUrlAtual, setYtUrl }) {
  _mostrarPlayer("youtube");

  const videoId = _extrairVideoId(url);
  if (!videoId) return;

  const tentarControle = () => {
    if (!ytReady || !ytPlayer) { setTimeout(tentarControle, 300); return; }

    if (mudouItem || ytUrlAtual !== url) {
      setYtUrl(url);
      ytPlayer.loadVideoById(videoId);
      if (status === "preparado") ytPlayer.pauseVideo();
    } else if (deveReiniciar) {
      // Volta ao início e continua tocando
      ytPlayer.seekTo(0, true);
      ytPlayer.playVideo();
    } else {
      if (status === "tocando") {
        ytPlayer.playVideo();
      } else {
        ytPlayer.pauseVideo();
      }
    }
  };
  tentarControle();
}

// ---------------------------------------------------------------------------
// Controle Áudio na Projeção
// ---------------------------------------------------------------------------
function _controlarAudio({ url, status, mudouItem, deveReiniciar }) {
  _mostrarPlayer("audio");

  const audioEl   = document.getElementById("audio-player");
  const audioWrap = document.getElementById("audio-wrapper");

  if (mudouItem || (url && audioEl.src !== url)) {
    audioEl.src = url;
    audioEl.load();
  } else if (deveReiniciar) {
    audioEl.currentTime = 0;
  }

  if (status === "tocando") {
    const playPromise = audioEl.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        const desbloquear = () => { audioEl.play(); document.removeEventListener("click", desbloquear); };
        document.addEventListener("click", desbloquear);
      });
    }
    audioWrap.classList.add("audio-playing");
  } else {
    audioEl.pause();
    audioWrap.classList.remove("audio-playing");
  }
}

// ---------------------------------------------------------------------------
// Controle Vídeo na Projeção
// ---------------------------------------------------------------------------
function _controlarVideo({ url, status, mudouItem, deveReiniciar }) {
  _mostrarPlayer("video");

  const videoEl = document.getElementById("video-player");

  if (mudouItem || (url && videoEl.src !== url)) {
    videoEl.src = url;
    videoEl.load();
  } else if (deveReiniciar) {
    videoEl.currentTime = 0;
  }

  if (status === "tocando") {
    const playPromise = videoEl.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        const desbloquear = () => { videoEl.play(); document.removeEventListener("click", desbloquear); };
        document.addEventListener("click", desbloquear);
      });
    }
  } else {
    videoEl.pause();
  }
}

// ---------------------------------------------------------------------------
// Exibe apenas o player correto
// ---------------------------------------------------------------------------
function _mostrarPlayer(tipo) {
  document.getElementById("youtube-wrapper").style.display = tipo === "youtube" ? "block" : "none";
  document.getElementById("audio-wrapper").style.display   = tipo === "audio"   ? "flex"  : "none";
  document.getElementById("video-wrapper").style.display   = tipo === "video"   ? "block" : "none";
}

// ---------------------------------------------------------------------------
// Limpa tudo — tela preta
// ---------------------------------------------------------------------------
function _limparTela(ytPlayer, ytReady) {
  if (ytReady && ytPlayer) {
    try { ytPlayer.stopVideo(); } catch (_) {}
  }

  const audioEl = document.getElementById("audio-player");
  if (audioEl) { audioEl.pause(); audioEl.src = ""; }

  const videoEl = document.getElementById("video-player");
  if (videoEl) { videoEl.pause(); videoEl.src = ""; }

  document.getElementById("youtube-wrapper").style.display = "none";
  document.getElementById("audio-wrapper").style.display   = "none";
  document.getElementById("video-wrapper").style.display   = "none";
}

// =============================================================================
// UTILITÁRIOS
// =============================================================================

function _extrairVideoId(url) {
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1);
    return u.searchParams.get("v") || u.pathname.split("/").pop();
  } catch (_) {
    return null;
  }
}

function _escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------------------------------------------------------------------------
// Toast / Notificações
// ---------------------------------------------------------------------------
window.showToast = function (mensagem, tipo = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const icons = { success: "✅", error: "❌", info: "ℹ️" };

  const toast     = document.createElement("div");
  toast.className = `toast ${tipo}`;
  toast.innerHTML = `<span>${icons[tipo] || "•"}</span><span>${mensagem}</span>`;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity    = "0";
    toast.style.transition = "opacity 0.3s";
    setTimeout(() => toast.remove(), 320);
  }, 4000);
};
