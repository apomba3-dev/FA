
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

const $ = id => document.getElementById(id);

let app;
let auth;
let db;
let currentUser = null;
let posts = [];
let currentView = "feed";
let currentCommentPost = null;
let authMode = "login";
let deferredInstall = null;
let unsubscribePosts = null;

const configReady =
  firebaseConfig.apiKey &&
  !firebaseConfig.apiKey.startsWith("COLOCA_") &&
  firebaseConfig.projectId &&
  !firebaseConfig.projectId.startsWith("TEU-");

const toast = message => {
  $("toast").textContent = message;
  $("toast").classList.add("show");

  setTimeout(() => {
    $("toast").classList.remove("show");
  }, 2800);
};

const initials = name =>
  (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(x => x[0])
    .join("")
    .toUpperCase();

const safe = value =>
  String(value || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

const dateLabel = timestamp => {
  if (!timestamp) return "Agora";

  const d = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

  return d.toLocaleString("pt-PT", {
    dateStyle: "medium",
    timeStyle: "short"
  });
};

/* =========================
   MENU PRINCIPAL
========================= */

function openMenu() {
  $("mainMenu").hidden = false;
  $("menuBackdrop").hidden = false;
  $("menuToggle").setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
}

function closeMenu() {
  $("mainMenu").hidden = true;
  $("menuBackdrop").hidden = true;
  $("menuToggle").setAttribute("aria-expanded", "false");
  document.body.style.overflow = "";
}

$("menuToggle").addEventListener("click", () => {
  if ($("mainMenu").hidden) {
    openMenu();
  } else {
    closeMenu();
  }
});

$("menuClose").addEventListener("click", closeMenu);
$("menuBackdrop").addEventListener("click", closeMenu);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeMenu();
});

$("homeLink").addEventListener("click", event => {
  event.preventDefault();
  setView("feed");
});

/* =========================
   UTILIZADOR
========================= */

function updateUserUI(user) {
  const name =
    user?.displayName ||
    user?.email?.split("@")[0] ||
    "Visitante";

  ["sideAvatar", "headerAvatar", "composerAvatar"].forEach(id => {
    $(id).textContent = initials(name);
  });

  $("sideName").textContent = name;
  $("sideEmail").textContent = user?.email || "Entra para começar";

  $("authBanner").hidden = !!user;
  $("sideAuthBtn").textContent = user
    ? "Terminar sessão"
    : "Entrar / Criar conta";

  $("logoutBtn").hidden = !user;

  $("composer").hidden = !user || currentView !== "feed";
}

/* =========================
   AUTENTICAÇÃO
========================= */

function openAuth() {
  $("authDialog").showModal();
  $("authMessage").textContent = "";
  $("logoutBtn").hidden = !currentUser;
}

function setAuthMode(mode) {
  authMode = mode;

  $("loginTab").classList.toggle("active", mode === "login");
  $("registerTab").classList.toggle("active", mode === "register");

  $("nameField").hidden = mode !== "register";

  $("authSubmit").textContent =
    mode === "login" ? "Entrar" : "Criar conta";

  $("password").autocomplete =
    mode === "login" ? "current-password" : "new-password";

  $("authMessage").textContent = "";
}

async function authSubmit(event) {
  event.preventDefault();

  $("authSubmit").disabled = true;

  try {
    const email = $("email").value.trim();
    const password = $("password").value;

    if (authMode === "register") {
      const name = $("displayName").value.trim();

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

      updateUserUI(auth.currentUser);
      toast("Conta criada! Bem-vindo à FA.");
    } else {
      await signInWithEmailAndPassword(
        auth,
        email,
        password
      );

      toast("Sessão iniciada.");
    }

    $("authDialog").close();

  } catch (e) {
    const messages = {
      "auth/email-already-in-use": "Este email já está registado.",
      "auth/invalid-email": "Email inválido.",
      "auth/weak-password": "A palavra-passe deve ter pelo menos 6 caracteres.",
      "auth/invalid-credential": "Email ou palavra-passe incorretos.",
      "auth/network-request-failed": "Verifica a tua ligação à internet."
    };

    $("authMessage").textContent =
      messages[e.code] || e.message || "Não foi possível entrar.";

  } finally {
    $("authSubmit").disabled = false;
  }
}

/* =========================
   PUBLICAÇÕES
========================= */

function renderFeed() {
  const term = $("searchInput").value.trim().toLowerCase();

  let shown = posts.filter(p => {
    let matchesView = false;

    if (currentView === "feed") {
      matchesView = p.type === "text" || !p.type;
    }

    if (currentView === "music") {
      matchesView = p.type === "music";
    }

    if (currentView === "videos") {
      matchesView = p.type === "video";
    }

    if (currentView === "images") {
      matchesView = p.type === "image";
    }

    if (currentView === "saved") {
      matchesView = currentUser &&
        (p.savedBy || []).includes(currentUser.uid);
    }

    if (currentView === "profile") {
      matchesView = p.uid === currentUser?.uid;
    }

    const matchesSearch =
      !term ||
      (p.text || "").toLowerCase().includes(term) ||
      (p.authorName || "").toLowerCase().includes(term) ||
      (p.fileName || "").toLowerCase().includes(term);

    return matchesView && matchesSearch;
  });

  $("resultCount").textContent =
    `${shown.length} publicação(ões)`;

  if (!shown.length) {
    const messages = {
      feed: "Ainda não existem publicações.",
      music: "Ainda não existem músicas nesta secção.",
      videos: "Ainda não existem vídeos nesta secção.",
      images: "Ainda não existem imagens nesta secção.",
      saved: "Ainda não guardaste nenhuma publicação.",
      profile: "Ainda não tens publicações."
    };

    $("feed").innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">✦</div>
        <h3>Nada por aqui ainda</h3>
        <p>${messages[currentView] || "As publicações aparecerão aqui."}</p>
      </div>
    `;

    return;
  }

  $("feed").innerHTML = shown.map(p => {
    const liked =
      currentUser && (p.likes || []).includes(currentUser.uid);

    const saved =
      currentUser && (p.savedBy || []).includes(currentUser.uid);

    let media = "";

    if (p.type === "music" && p.mediaUrl) {
      media = `
        <div class="audio-panel">
          <div class="audio-art">♫</div>
          <div class="audio-info">
            <strong>${safe(p.fileName || "Faixa de áudio")}</strong>
            <small>Áudio partilhado na FA</small>
            <audio controls preload="metadata" src="${safe(p.mediaUrl)}"></audio>
          </div>
        </div>
      `;
    }

    if (p.type === "video" && p.mediaUrl) {
      media = `
        <video
          class="media-player"
          controls
          playsinline
          preload="metadata"
          src="${safe(p.mediaUrl)}">
        </video>
      `;
    }

    if (p.type === "image" && p.mediaUrl) {
      media = `
        <img
          class="media-player"
          src="${safe(p.mediaUrl)}"
          alt="${safe(p.fileName || "Imagem publicada na FA")}"
          loading="lazy">
      `;
    }

    const download =
      p.allowDownload && p.mediaUrl
        ? `
          <a
            class="action-btn download"
            href="${safe(p.mediaUrl)}"
            download="${safe(p.fileName || "FA-media")}"
            target="_blank"
            rel="noopener">
            ⇩ Baixar
          </a>
        `
        : "";

    return `
      <article class="post card" data-post="${safe(p.id)}">

        <div class="post-head">
          <div class="avatar">${safe(initials(p.authorName))}</div>

          <div class="post-author">
            <strong>${safe(p.authorName || "Utilizador FA")}</strong>
            <small>${dateLabel(p.createdAt)}</small>
          </div>

          ${
            p.uid === currentUser?.uid
              ? `<span class="post-menu" title="A tua publicação">•••</span>`
              : ""
          }
        </div>

        ${p.text ? `<p class="post-text">${safe(p.text)}</p>` : ""}

        ${media}

        <div class="post-actions">

          <button
            class="action-btn ${liked ? "liked" : ""}"
            data-action="like"
            data-id="${safe(p.id)}">
            ${liked ? "♥ Gostaste" : "♡ Gostar"} · ${(p.likes || []).length}
          </button>

          <button
            class="action-btn"
            data-action="comments"
            data-id="${safe(p.id)}">
            ◯ Comentar · ${(p.comments || []).length}
          </button>

          <button
            class="action-btn ${saved ? "liked" : ""}"
            data-action="save"
            data-id="${safe(p.id)}">
            ${saved ? "▣ Guardado" : "▱ Guardar"}
          </button>

          ${download}

        </div>
      </article>
    `;
  }).join("");
}

/* =========================
   NAVEGAÇÃO ENTRE SECÇÕES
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

  $("viewTitle").textContent = titles[view][0];
  $("viewSubtitle").textContent = titles[view][1];

  document.querySelectorAll("[data-view]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.view === view
    );
  });

  $("composer").hidden =
    !currentUser || view !== "feed";

  $("openComposer").hidden = view !== "feed";

  closeMenu();
  renderFeed();
}

/* =========================
   FIRESTORE
========================= */

function listenPosts() {
  if (unsubscribePosts) {
    unsubscribePosts();
  }

  const q = query(
    collection(db, "posts"),
    orderBy("createdAt", "desc")
  );

  unsubscribePosts = onSnapshot(
    q,
    snapshot => {
      posts = snapshot.docs.map(d => ({
        id: d.id,
        ...d.data()
      }));

      renderFeed();
    },
    error => {
      console.error(error);

      toast(
        "Não foi possível carregar publicações. Verifica as regras do Firestore."
      );
    }
  );
}

/* =========================
   CRIAR PUBLICAÇÃO DE TEXTO
========================= */

async function publish() {
  if (!currentUser) {
    return openAuth();
  }

  if (currentView !== "feed") {
    return toast("Para publicar texto, abre a página Início.");
  }

  const text = $("postText").value.trim();

  if (!text) {
    return toast("Escreve alguma coisa antes de publicar.");
  }

  $("publishBtn").disabled = true;

  try {
    await addDoc(collection(db, "posts"), {
      uid: currentUser.uid,

      authorName:
        currentUser.displayName ||
        currentUser.email.split("@")[0],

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

    $("postText").value = "";

    $("composer").hidden = true;

    toast("Publicação partilhada com sucesso!");

  } catch (e) {
    console.error(e);

    toast(
      e.message || "Erro ao publicar. Verifica as regras do Firestore."
    );

  } finally {
    $("publishBtn").disabled = false;
  }
}

/* =========================
   GOSTAR E GUARDAR
========================= */

async function mutatePost(id, action) {
  if (!currentUser) {
    return openAuth();
  }

  const postRef = doc(db, "posts", id);
  const post = posts.find(p => p.id === id);

  if (!post) return;

  const field = action === "like" ? "likes" : "savedBy";

  const values = post[field] || [];
  const alreadyDone = values.includes(currentUser.uid);

  try {
    await updateDoc(postRef, {
      [field]: alreadyDone
        ? arrayRemove(currentUser.uid)
        : arrayUnion(currentUser.uid)
    });

  } catch (e) {
    console.error(e);

    toast(
      "Não foi possível atualizar. Verifica as regras do Firestore."
    );
  }
}

/* =========================
   COMENTÁRIOS
========================= */

async function openComments(id) {
  currentCommentPost = id;

  $("commentsDialog").showModal();

  const post = posts.find(p => p.id === id);
  const comments = post?.comments || [];

  $("commentsList").innerHTML = comments.length
    ? comments.map(c => `
        <div class="comment">
          <strong>${safe(c.name)}</strong>
          ${safe(c.text)}
        </div>
      `).join("")
    : `<p class="muted">Ainda não há comentários.</p>`;
}

async function sendComment(event) {
  event.preventDefault();

  if (!currentUser) {
    return openAuth();
  }

  const text = $("commentInput").value.trim();

  if (!text || !currentCommentPost) return;

  try {
    await updateDoc(
      doc(db, "posts", currentCommentPost),
      {
        comments: arrayUnion({
          uid: currentUser.uid,

          name:
            currentUser.displayName ||
            currentUser.email.split("@")[0],

          text,
          createdAt: Date.now()
        })
      }
    );

    $("commentInput").value = "";

    openComments(currentCommentPost);

  } catch (e) {
    console.error(e);
    toast("Não foi possível comentar.");
  }
}

/* =========================
   LIGAÇÃO AO FIREBASE
========================= */

if (!configReady) {
  $("feed").innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">⚙</div>
      <h3>Configura o Firebase</h3>
      <p>Verifica os dados do ficheiro firebase-config.js.</p>
    </div>
  `;

  $("authBanner").hidden = false;

} else {
  app = initializeApp(firebaseConfig);

  auth = getAuth(app);
  db = getFirestore(app);

  onAuthStateChanged(auth, user => {
    currentUser = user;

    updateUserUI(user);
    listenPosts();

    if (user && $("authDialog").open) {
      $("authDialog").close();
    }
  });
}

/* =========================
   EVENTOS DOS BOTÕES
========================= */

$("year").textContent = new Date().getFullYear();

$("openComposer").addEventListener("click", () => {
  if (!currentUser) {
    return openAuth();
  }

  $("composer").hidden = false;
  $("postText").focus();
});

$("sideAuthBtn").addEventListener("click", () => {
  closeMenu();

  if (currentUser) {
    signOut(auth);
  } else {
    openAuth();
  }
});

$("bannerAuthBtn").addEventListener("click", openAuth);

$("loginTab").addEventListener("click", () => {
  setAuthMode("login");
});

$("registerTab").addEventListener("click", () => {
  setAuthMode("register");
});

$("authForm").addEventListener("submit", authSubmit);

$("logoutBtn").addEventListener("click", () => {
  signOut(auth).then(() => {
    $("authDialog").close();
    toast("Sessão terminada.");
  });
});

$("publishBtn").addEventListener("click", publish);

$("commentForm").addEventListener("submit", sendComment);

$("searchInput").addEventListener("input", renderFeed);

document.querySelectorAll("[data-view]").forEach(button => {
  button.addEventListener("click", () => {
    setView(button.dataset.view);
  });
});

$("feed").addEventListener("click", event => {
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

$("headerAvatar").addEventListener("click", () => {
  if (currentUser) {
    setView("profile");
  } else {
    openAuth();
  }
});

/* =========================
   INSTALAÇÃO DA FA
========================= */

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();

  deferredInstall = event;
  $("installBtn").hidden = false;
});

$("installBtn").addEventListener("click", async () => {
  if (!deferredInstall) return;

  deferredInstall.prompt();

  await deferredInstall.userChoice;

  deferredInstall = null;
  $("installBtn").hidden = true;
});

/* =========================
   SERVICE WORKER
========================= */

if (
  "serviceWorker" in navigator &&
  location.protocol.startsWith("http")
) {
  navigator.serviceWorker
    .register("./sw.js")
    .catch(console.warn);
}
