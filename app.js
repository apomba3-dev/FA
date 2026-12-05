
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

import {
  getFirestore,
  collection,
  addDoc,
  query,
  orderBy,
  onSnapshot,
  serverTimestamp,
  doc,
  updateDoc,
  arrayUnion,
  arrayRemove
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

import { firebaseConfig } from "./firebase-config.js";

/* =========================
   ESTADO DA APLICAÇÃO
========================= */

const $ = id => document.getElementById(id);

let app = null;
let auth = null;
let db = null;

let currentUser = null;
let posts = [];
let currentView = "feed";
let currentCommentPost = null;
let authMode = "login";
let deferredInstall = null;
let unsubscribePosts = null;

const configReady =
  firebaseConfig &&
  firebaseConfig.apiKey &&
  !firebaseConfig.apiKey.startsWith("COLOCA_") &&
  firebaseConfig.projectId &&
  !firebaseConfig.projectId.startsWith("TEU-");

/* =========================
   FUNÇÕES AUXILIARES
========================= */

function on(id, event, callback) {
  const element = $(id);
  if (element) {
    element.addEventListener(event, callback);
  }
}

function setText(id, value) {
  const element = $(id);
  if (element) {
    element.textContent = value;
  }
}

function toast(message) {
  const element = $("toast");

  if (!element) {
    console.log(message);
    return;
  }

  element.textContent = message;
  element.classList.add("show");

  setTimeout(() => {
    element.classList.remove("show");
  }, 2800);
}

function initials(name) {
  return (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(x => x[0])
    .join("")
    .toUpperCase();
}

function safe(value) {
  return String(value || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function dateLabel(timestamp) {
  if (!timestamp) return "Agora";

  const date = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

  if (Number.isNaN(date.getTime())) return "Agora";

  return date.toLocaleString("pt-PT", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function getUserName(user) {
  return (
    user?.displayName ||
    user?.email?.split("@")[0] ||
    "Visitante"
  );
}

/* =========================
   MENU PRINCIPAL
========================= */

function openMenu() {
  const menu = $("mainMenu");
  const backdrop = $("menuBackdrop");
  const toggle = $("menuToggle");

  if (!menu || !backdrop) {
    console.error("Menu não encontrado. Verifica o index.html.");
    return;
  }

  menu.hidden = false;
  backdrop.hidden = false;

  if (toggle) {
    toggle.setAttribute("aria-expanded", "true");
  }

  document.body.style.overflow = "hidden";
}

function closeMenu() {
  const menu = $("mainMenu");
  const backdrop = $("menuBackdrop");
  const toggle = $("menuToggle");

  if (menu) menu.hidden = true;
  if (backdrop) backdrop.hidden = true;

  if (toggle) {
    toggle.setAttribute("aria-expanded", "false");
  }

  document.body.style.overflow = "";
}

on("menuToggle", "click", () => {
  const menu = $("mainMenu");

  if (!menu) {
    toast("Não foi encontrado o menu. Verifica o index.html.");
    return;
  }

  if (menu.hidden) {
    openMenu();
  } else {
    closeMenu();
  }
});

on("menuClose", "click", closeMenu);
on("menuBackdrop", "click", closeMenu);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeMenu();
  }
});

on("homeLink", "click", event => {
  event.preventDefault();
  setView("feed");
});

/* =========================
   UTILIZADOR
========================= */

function updateUserUI(user) {
  const name = getUserName(user);

  ["sideAvatar", "headerAvatar", "composerAvatar"].forEach(id => {
    setText(id, initials(name));
  });

  setText("sideName", name);
  setText("sideEmail", user?.email || "Entra para começar");

  if ($("authBanner")) {
    $("authBanner").hidden = !!user;
  }

  setText(
    "sideAuthBtn",
    user ? "Terminar sessão" : "Entrar / Criar conta"
  );

  if ($("logoutBtn")) {
    $("logoutBtn").hidden = !user;
  }

  if ($("composer")) {
    $("composer").hidden =
      !user || currentView !== "feed";
  }
}

/* =========================
   AUTENTICAÇÃO
========================= */

function openAuth() {
  const dialog = $("authDialog");

  if (!dialog) {
    toast("Janela de autenticação não encontrada.");
    return;
  }

  if (!dialog.open) {
    dialog.showModal();
  }

  setText("authMessage", "");

  if ($("logoutBtn")) {
    $("logoutBtn").hidden = !currentUser;
  }
}

function setAuthMode(mode) {
  authMode = mode;

  if ($("loginTab")) {
    $("loginTab").classList.toggle("active", mode === "login");
  }

  if ($("registerTab")) {
    $("registerTab").classList.toggle("active", mode === "register");
  }

  if ($("nameField")) {
    $("nameField").hidden = mode !== "register";
  }

  setText(
    "authSubmit",
    mode === "login" ? "Entrar" : "Criar conta"
  );

  if ($("password")) {
    $("password").autocomplete =
      mode === "login" ? "current-password" : "new-password";
  }

  setText("authMessage", "");
}

async function authSubmit(event) {
  event.preventDefault();

  const submitButton = $("authSubmit");

  if (submitButton) submitButton.disabled = true;

  try {
    const email = $("email")?.value.trim();
    const password = $("password")?.value;

    if (!email || !password) {
      throw new Error("Preenche o email e a palavra-passe.");
    }

    if (authMode === "register") {
      const name = $("displayName")?.value.trim();

      if (!name) {
        throw new Error("Escreve o teu nome.");
      }

      const result = await createUserWithEmailAndPassword(
        auth,
        email,
        password
      );

      await updateProfile(result.user, {
        displayName: name
      });

      currentUser = result.user;
      updateUserUI(result.user);

      toast("Conta criada com sucesso!");

    } else {
      await signInWithEmailAndPassword(
        auth,
        email,
        password
      );

      toast("Sessão iniciada com sucesso!");
    }

    $("authDialog")?.close();

  } catch (error) {
    console.error(error);

    const messages = {
      "auth/email-already-in-use": "Este email já está registado.",
      "auth/invalid-email": "Email inválido.",
      "auth/weak-password": "A palavra-passe deve ter pelo menos 6 caracteres.",
      "auth/invalid-credential": "Email ou palavra-passe incorretos.",
      "auth/network-request-failed": "Verifica a tua ligação à internet."
    };

    setText(
      "authMessage",
      messages[error.code] || error.message || "Não foi possível entrar."
    );

  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

/* =========================
   COMENTÁRIOS
========================= */

function renderComments() {
  const list = $("commentsList");

  if (!list || !currentCommentPost) return;

  const post = posts.find(p => p.id === currentCommentPost);
  const comments = post?.comments || [];

  if (!comments.length) {
    list.innerHTML = `
      <p class="muted">Ainda não há comentários.</p>
    `;
    return;
  }

  list.innerHTML = comments.map(comment => `
    <div class="comment">
      <strong>${safe(comment.name || "Utilizador")}</strong>
      <p>${safe(comment.text)}</p>
      <small>${dateLabel(comment.createdAt)}</small>
    </div>
  `).join("");
}

function openComments(id) {
  currentCommentPost = id;

  const dialog = $("commentsDialog");

  if (!dialog) {
    toast("Janela de comentários não encontrada.");
    return;
  }

  if (!dialog.open) {
    dialog.showModal();
  }

  renderComments();
}

async function sendComment(event) {
  event.preventDefault();

  if (!currentUser) {
    openAuth();
    return;
  }

  const input = $("commentInput");
  const text = input?.value.trim();

  if (!text || !currentCommentPost) return;

  const post = posts.find(p => p.id === currentCommentPost);

  if (!post) {
    toast("Esta publicação já não está disponível.");
    return;
  }

  const submitButton = $("commentForm")?.querySelector(
    'button[type="submit"]'
  );

  if (submitButton) submitButton.disabled = true;

  try {
    await updateDoc(
      doc(db, "posts", currentCommentPost),
      {
        comments: arrayUnion({
          uid: currentUser.uid,
          name: getUserName(currentUser),
          text,
          createdAt: Date.now()
        })
      }
    );

    if (input) input.value = "";

    toast("Comentário enviado!");

  } catch (error) {
    console.error("Erro ao comentar:", error);

    toast(
      "Não foi possível comentar. Verifica as regras do Firestore."
    );

  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

/* =========================
   PUBLICAÇÕES
========================= */

function renderFeed() {
  const feed = $("feed");

  if (!feed) return;

  const term = $("searchInput")?.value.trim().toLowerCase() || "";

  const shown = posts.filter(post => {
    let matchesView = false;

    if (currentView === "feed") {
      matchesView = post.type === "text" || !post.type;
    }

    if (currentView === "music") {
      matchesView = post.type === "music";
    }

    if (currentView === "videos") {
      matchesView = post.type === "video";
    }

    if (currentView === "images") {
      matchesView = post.type === "image";
    }

    if (currentView === "saved") {
      matchesView = !!currentUser &&
        (post.savedBy || []).includes(currentUser.uid);
    }

    if (currentView === "profile") {
      matchesView = post.uid === currentUser?.uid;
    }

    const matchesSearch =
      !term ||
      (post.text || "").toLowerCase().includes(term) ||
      (post.authorName || "").toLowerCase().includes(term) ||
      (post.fileName || "").toLowerCase().includes(term);

    return matchesView && matchesSearch;
  });

  setText("resultCount", `${shown.length} publicação(ões)`);

  if (!shown.length) {
    const messages = {
      feed: "Ainda não existem publicações.",
      music: "Ainda não existem músicas nesta secção.",
      videos: "Ainda não existem vídeos nesta secção.",
      images: "Ainda não existem imagens nesta secção.",
      saved: "Ainda não guardaste nenhuma publicação.",
      profile: "Ainda não tens publicações."
    };

    feed.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">✦</div>
        <h3>Nada por aqui ainda</h3>
        <p>${messages[currentView] || "As publicações aparecerão aqui."}</p>
      </div>
    `;

    renderComments();
    return;
  }

  feed.innerHTML = shown.map(post => {
    const liked =
      !!currentUser &&
      (post.likes || []).includes(currentUser.uid);

    const saved =
      !!currentUser &&
      (post.savedBy || []).includes(currentUser.uid);

    let media = "";

    if (post.type === "music" && post.mediaUrl) {
      media = `
        <div class="audio-panel">
          <div class="audio-art">♫</div>
          <div class="audio-info">
            <strong>${safe(post.fileName || "Faixa de áudio")}</strong>
            <small>Áudio partilhado na FA</small>
            <audio controls preload="metadata"
              src="${safe(post.mediaUrl)}"></audio>
          </div>
        </div>
      `;
    }

    if (post.type === "video" && post.mediaUrl) {
      media = `
        <video class="media-player"
          controls playsinline preload="metadata"
          src="${safe(post.mediaUrl)}"></video>
      `;
    }

    if (post.type === "image" && post.mediaUrl) {
      media = `
        <img class="media-player"
          src="${safe(post.mediaUrl)}"
          alt="${safe(post.fileName || "Imagem publicada na FA")}"
          loading="lazy">
      `;
    }

    const download =
      post.allowDownload && post.mediaUrl
        ? `
          <a class="action-btn download"
            href="${safe(post.mediaUrl)}"
            download="${safe(post.fileName || "FA-media")}"
            target="_blank" rel="noopener">
            ⇩ Baixar
          </a>
        `
        : "";

    return `
      <article class="post card" data-post="${safe(post.id)}">

        <div class="post-head">
          <div class="avatar">
            ${safe(initials(post.authorName))}
          </div>

          <div class="post-author">
            <strong>${safe(post.authorName || "Utilizador FA")}</strong>
            <small>${dateLabel(post.createdAt)}</small>
          </div>

          ${
            post.uid === currentUser?.uid
              ? `<span class="post-menu" title="A tua publicação">•••</span>`
              : ""
          }
        </div>

        ${post.text ? `<p class="post-text">${safe(post.text)}</p>` : ""}

        ${media}

        <div class="post-actions">

          <button class="action-btn ${liked ? "liked" : ""}"
            data-action="like" data-id="${safe(post.id)}">
            ${liked ? "♥ Gostaste" : "♡ Gostar"} · ${(post.likes || []).length}
          </button>

          <button class="action-btn"
            data-action="comments" data-id="${safe(post.id)}">
            ◯ Comentar · ${(post.comments || []).length}
          </button>

          <button class="action-btn ${saved ? "liked" : ""}"
            data-action="save" data-id="${safe(post.id)}">
            ${saved ? "▣ Guardado" : "▱ Guardar"}
          </button>

          ${download}

        </div>
      </article>
    `;
  }).join("");

  renderComments();
}

/* =========================
   NAVEGAÇÃO
========================= */

function setView(view) {
  const allowedViews = [
    "feed",
    "music",
    "videos",
    "images",
    "saved",
    "profile"
  ];

  if (!allowedViews.includes(view)) return;

  currentView = view;

  const titles = {
    feed: [
      "Publicações",
      "Acompanha o que a comunidade está a partilhar."
    ],
    music: [
      "Música",
      "Descobre músicas partilhadas pela comunidade."
    ],
    videos: [
      "Vídeos",
      "Assiste aos vídeos da comunidade FA."
    ],
    images: [
      "Imagens",
      "Descobre fotografias partilhadas na FA."
    ],
    saved: [
      "Guardados",
      "Os conteúdos que escolheste guardar."
    ],
    profile: [
      "Meu perfil",
      "As tuas publicações na comunidade."
    ]
  };

  setText("viewTitle", titles[view][0]);
  setText("viewSubtitle", titles[view][1]);

  document.querySelectorAll("[data-view]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.view === view
    );
  });

  if ($("composer")) {
    $("composer").hidden = !currentUser || view !== "feed";
  }

  if ($("openComposer")) {
    $("openComposer").hidden = view !== "feed";
  }

  closeMenu();
  renderFeed();
}

/* =========================
   FIRESTORE
========================= */

function listenPosts() {
  if (!db) return;

  if (unsubscribePosts) {
    unsubscribePosts();
    unsubscribePosts = null;
  }

  const postsQuery = query(
    collection(db, "posts"),
    orderBy("createdAt", "desc")
  );

  unsubscribePosts = onSnapshot(
    postsQuery,
    snapshot => {
      posts = snapshot.docs.map(document => ({
        id: document.id,
        ...document.data()
      }));

      renderFeed();
    },
    error => {
      console.error("Erro ao carregar publicações:", error);

      toast(
        "Erro ao carregar publicações. Verifica as regras do Firestore."
      );
    }
  );
}

/* =========================
   CRIAR PUBLICAÇÃO
========================= */

async function publish() {
  if (!currentUser) {
    openAuth();
    return;
  }

  if (currentView !== "feed") {
    toast("Abre a página Publicações para escrever.");
    return;
  }

  const input = $("postText");
  const text = input?.value.trim();

  if (!text) {
    toast("Escreve alguma coisa antes de publicar.");
    return;
  }

  const button = $("publishBtn");

  if (button) button.disabled = true;

  try {
    await addDoc(collection(db, "posts"), {
      uid: currentUser.uid,
      authorName: getUserName(currentUser),
      text,
      type: "text",
      mediaUrl: "",
      fileName: "",
      allowDownload: false,
      likes: [],
      savedBy: [],
      comments: [],
      createdAt: serverTimestamp()
    });

    if (input) input.value = "";

    if ($("composer")) {
      $("composer").hidden = true;
    }

    toast("Publicação partilhada com sucesso!");

  } catch (error) {
    console.error("Erro ao publicar:", error);

    toast(
      error.message || "Erro ao publicar. Verifica as regras do Firestore."
    );

  } finally {
    if (button) button.disabled = false;
  }
}

/* =========================
   GOSTAR E GUARDAR
========================= */

async function mutatePost(id, action) {
  if (!currentUser) {
    openAuth();
    return;
  }

  const post = posts.find(item => item.id === id);

  if (!post) return;

  const field = action === "like" ? "likes" : "savedBy";
  const values = post[field] || [];
  const alreadyDone = values.includes(currentUser.uid);

  try {
    await updateDoc(doc(db, "posts", id), {
      [field]: alreadyDone
        ? arrayRemove(currentUser.uid)
        : arrayUnion(currentUser.uid)
    });

  } catch (error) {
    console.error("Erro ao atualizar publicação:", error);

    toast(
      "Não foi possível atualizar. Verifica as regras do Firestore."
    );
  }
}

/* =========================
   EVENTOS DOS BOTÕES
========================= */

if ($("year")) {
  $("year").textContent = new Date().getFullYear();
}

on("openComposer", "click", () => {
  if (!currentUser) {
    openAuth();
    return;
  }

  if ($("composer")) {
    $("composer").hidden = false;
  }

  $("postText")?.focus();
});

on("sideAuthBtn", "click", () => {
  closeMenu();

  if (currentUser) {
    signOut(auth).catch(console.error);
  } else {
    openAuth();
  }
});

on("bannerAuthBtn", "click", openAuth);

on("loginTab", "click", () => {
  setAuthMode("login");
});

on("registerTab", "click", () => {
  setAuthMode("register");
});

on("authForm", "submit", authSubmit);

on("logoutBtn", "click", async () => {
  try {
    await signOut(auth);
    $("authDialog")?.close();
    toast("Sessão terminada.");
  } catch (error) {
    console.error(error);
    toast("Não foi possível terminar a sessão.");
  }
});

on("publishBtn", "click", publish);

on("commentForm", "submit", sendComment);

on("searchInput", "input", renderFeed);

document.querySelectorAll("[data-view]").forEach(button => {
  button.addEventListener("click", () => {
    setView(button.dataset.view);
  });
});

on("feed", "click", event => {
  const button = event.target.closest("[data-action]");

  if (!button) return;

  const { action, id } = button.dataset;

  if (action === "like" || action === "save") {
    mutatePost(id, action);
  }

  if (action === "comments") {
    openComments(id);
  }
});

on("headerAvatar", "click", () => {
  if (currentUser) {
    setView("profile");
  } else {
    openAuth();
  }
});

/* =========================
   FIREBASE
========================= */

if (!configReady) {
  if ($("feed")) {
    $("feed").innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚙</div>
        <h3>Configura o Firebase</h3>
        <p>Verifica os dados do ficheiro firebase-config.js.</p>
      </div>
    `;
  }

  if ($("authBanner")) {
    $("authBanner").hidden = false;
  }

  console.error("Configuração Firebase incompleta.");

} else {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);

    onAuthStateChanged(auth, user => {
      currentUser = user;

      updateUserUI(user);
      listenPosts();

      if (user && $("authDialog")?.open) {
        $("authDialog").close();
      }
    });

  } catch (error) {
    console.error("Erro a
