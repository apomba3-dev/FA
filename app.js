
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

import {
  getFirestore,
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = id => document.getElementById(id);

let currentUser = null;
let currentView = "feed";
let allPosts = [];
let activeCommentPost = null;
let authMode = "login";
let stopPosts = null;
let stopComments = null;

const titles = {
  feed: ["Publicações", "O que está a acontecer na FACEANGOLA."],
  music: ["Música", "Descobre e partilha música na FACEANGOLA."],
  videos: ["Vídeos", "Vídeos partilhados na FACEANGOLA."],
  images: ["Imagens", "Imagens e fotografias da comunidade."],
  saved: ["Guardados", "As tuas publicações guardadas."],
  profile: ["Meu perfil", "As tuas publicações na FACEANGOLA."]
};

function toast(message) {
  const el = $("toast");
  if (!el) return;

  el.textContent = message;
  el.classList.add("show");

  setTimeout(() => {
    el.classList.remove("show");
  }, 2800);
}

function on(id, event, callback) {
  const el = $(id);
  if (el) el.addEventListener(event, callback);
}

/* MENU */

function openMenu() {
  $("mainMenu").hidden = false;
  $("menuBackdrop").hidden = false;
  $("menuToggle").setAttribute("aria-expanded", "true");
}

function closeMenu() {
  $("mainMenu").hidden = true;
  $("menuBackdrop").hidden = true;
  $("menuToggle").setAttribute("aria-expanded", "false");
}

/* AUTENTICAÇÃO */

function openAuth() {
  const dialog = $("authDialog");

  $("authMessage").textContent = "";
  setAuthMode("login");

  if (!dialog.open) {
    dialog.showModal();
  }
}

function setAuthMode(mode) {
  authMode = mode;

  const registering = mode === "register";

  $("authTitle").textContent = registering
    ? "Criar conta na FACEANGOLA"
    : "Entrar na FACEANGOLA";

  $("authName").hidden = !registering;
  $("authName").required = registering;

  $("authSubmit").textContent = registering
    ? "Criar conta"
    : "Entrar";

  $("authSwitch").textContent = registering
    ? "Já tenho uma conta"
    : "Criar uma conta";

  const forgotButton = $("forgotPassword");

  if (forgotButton) {
    forgotButton.hidden = registering;
  }

  $("authMessage").textContent = "";
}

function updateUserInterface(user) {
  currentUser = user;

  $("authBanner").hidden = !!user;
  $("composer").hidden = !user;
  $("logoutBtn").hidden = !user;
  $("menuLogin").hidden = !!user;

  $("menuUserName").textContent =
    user?.displayName || "Visitante";

  $("menuUserEmail").textContent =
    user?.email || "Entra na tua conta";

  $("headerAvatar").textContent =
    user?.displayName?.[0]?.toUpperCase() || "FA";
}

/* NAVEGAÇÃO */

function setView(view) {
  currentView = view;

  const info = titles[view] || titles.feed;

  $("viewTitle").textContent = info[0];
  $("viewSubtitle").textContent = info[1];

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.view === view
    );
  });

  closeMenu();
  renderFeed();
}

/* PUBLICAÇÕES */

function listenPosts() {
  if (stopPosts) stopPosts();

  const postsQuery = query(
    collection(db, "posts"),
    orderBy("createdAt", "desc")
  );

  stopPosts = onSnapshot(
    postsQuery,
    snapshot => {
      allPosts = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      renderFeed();
    },
    error => {
      console.error("ERRO AO CARREGAR PUBLICAÇÕES:", error);

      $("feed").innerHTML =
        '<p class="empty">Não foi possível carregar as publicações. Verifica as regras do Firestore.</p>';
    }
  );
}

function safeText(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function validHttpUrl(value) {
  try {
    const url = new URL(value);

    return (
      url.protocol === "https:" ||
      url.protocol === "http:"
    );
  } catch {
    return false;
  }
}

function formatDate(timestamp) {
  if (!timestamp?.toDate) return "Agora";

  return timestamp.toDate().toLocaleString("pt-PT");
}

async function getSaved(postId) {
  if (!currentUser) return false;

  const ref = doc(
    db,
    "users",
    currentUser.uid,
    "saved",
    postId
  );

  const snap = await getDoc(ref);

  return snap.exists();
}

async function getLiked(postId) {
  if (!currentUser) return false;

  const ref = doc(
    db,
    "posts",
    postId,
    "likes",
    currentUser.uid
  );

  const snap = await getDoc(ref);

  return snap.exists();
}

async function renderFeed() {
  const feed = $("feed");

  if (!feed) return;

  let posts = [...allPosts];

  const search = $("searchInput").value.trim().toLowerCase();

  if (currentView === "music") {
    posts = posts.filter(post => post.type === "music");

  } else if (currentView === "videos") {
    posts = posts.filter(post => post.type === "video");

  } else if (currentView === "images") {
    posts = posts.filter(post => post.type === "image");

  } else if (currentView === "profile") {
    posts = posts.filter(post => post.uid === currentUser?.uid);

  } else if (currentView === "saved") {
    if (!currentUser) {
      feed.innerHTML =
        '<p class="empty">Entra na tua conta para ver os guardados.</p>';
      return;
    }

    try {
      const savedSnapshot = await getDocs(
        collection(db, "users", currentUser.uid, "saved")
      );

      const savedIds = savedSnapshot.docs.map(item => item.id);

      posts = posts.filter(post => savedIds.includes(post.id));

    } catch (error) {
      console.error("ERRO AO CARREGAR GUARDADOS:", error);

      feed.innerHTML =
        '<p class="empty">Não foi possível carregar os guardados.</p>';

      return;
    }

  } else {
    posts = posts.filter(post => post.type === "text");
  }

  if (search) {
    posts = posts.filter(post =>
      `${post.text || ""} ${post.author || ""}`
        .toLowerCase()
        .includes(search)
    );
  }

  if (!posts.length) {
    feed.innerHTML =
      '<p class="empty">Ainda não existem publicações nesta secção.</p>';

    return;
  }

  feed.innerHTML = "";

  for (const post of posts) {
    try {
      const liked = await getLiked(post.id);
      const saved = await getSaved(post.id);

      const article = document.createElement("article");

      article.className = "post";

      const media =
        post.mediaUrl && validHttpUrl(post.mediaUrl)
          ? post.type === "image"
            ? `<img class="post-media" src="${safeText(post.mediaUrl)}" alt="Imagem publicada">`
            : post.type === "video"
              ? `<a href="${safeText(post.mediaUrl)}" target="_blank" rel="noopener">▶ Abrir vídeo</a>`
              : post.type === "music"
                ? `<a href="${safeText(post.mediaUrl)}" target="_blank" rel="noopener">🎵 Ouvir música</a>`
                : ""
          : "";

      article.innerHTML = `
        <div class="post-header">
          <div class="avatar">${safeText((post.author || "FA")[0].toUpperCase())}</div>

          <div class="post-author">
            <strong>${safeText(post.author || "Utilizador FACEANGOLA")}</strong>
            <small>${safeText(post.type || "text")} · ${formatDate(post.createdAt)}</small>
          </div>
        </div>

        <div class="post-text">${safeText(post.text || "")}</div>

        ${media}

        <div class="post-actions">
          <button class="action-btn ${liked ? "active" : ""}" data-action="like">♥ Gostar</button>
          <button class="action-btn" data-action="comment">💬 Comentar</button>
          <button class="action-btn ${saved ? "active" : ""}" data-action="save">🔖 Guardar</button>
        </div>
      `;

      article.querySelector('[data-action="like"]')
        .addEventListener("click", () => toggleLike(post));

      article.querySelector('[data-action="comment"]')
        .addEventListener("click", () => openComments(post));

      article.querySelector('[data-action="save"]')
        .addEventListener("click", () => toggleSave(post));

      feed.appendChild(article);

    } catch (error) {
      console.error("ERRO AO MOSTRAR PUBLICAÇÃO:", error);
    }
  }
}

/* CRIAR PUBLICAÇÃO */

async function publishPost() {
  if (!currentUser) {
    openAuth();
    return;
  }

  const text = $("postText").value.trim();
  const type = $("postType").value;
  const mediaUrl = $("mediaUrl").value.trim();

  if (!text && !mediaUrl) {
    toast("Escreve alguma coisa ou coloca um link.");
    return;
  }

  if (mediaUrl && !validHttpUrl(mediaUrl)) {
    toast("O link deve começar por http:// ou https://");
    return;
  }

  $("publishBtn").disabled = true;

  try {
    await addDoc(collection(db, "posts"), {
      uid: currentUser.uid,
      author: currentUser.displayName || currentUser.email,
      text,
      type,
      mediaUrl,
      createdAt: serverTimestamp()
    });

    $("postText").value = "";
    $("mediaUrl").value = "";
    $("postType").value = "text";

    toast("Publicação criada na FACEANGOLA!");

  } catch (error) {
    console.error("ERRO AO PUBLICAR:", error);

    toast("Erro ao publicar: " + error.message);

  } finally {
    $("publishBtn").disabled = false;
  }
}

/* GOSTOS */

async function toggleLike(post) {
  if (!currentUser) {
    openAuth();
    return;
  }

  const likeRef = doc(
    db,
    "posts",
    post.id,
    "likes",
    currentUser.uid
  );

  try {
    const snap = await getDoc(likeRef);

    if (snap.exists()) {
      await deleteDoc(likeRef);
    } else {
      await setDoc(likeRef, {
        uid: currentUser.uid,
        createdAt: serverTimestamp()
      });
    }

    renderFeed();

  } catch (error) {
    console.error("ERRO NO GOSTO:", error);

    toast("Não foi possível atualizar o gosto.");
  }
}

/* GUARDAR PUBLICAÇÕES */

async function toggleSave(post) {
  if (!currentUser) {
    openAuth();
    return;
  }

  const saveRef = doc(
    db,
    "users",
    currentUser.uid,
    "saved",
    post.id
  );

  try {
    const snap = await getDoc(saveRef);

    if (snap.exists()) {
      await deleteDoc(saveRef);

      toast("Publicação retirada dos guardados.");

    } else {
      await setDoc(saveRef, {
        postId: post.id,
        createdAt: serverTimestamp()
      });

      toast("Publicação guardada!");
    }

    renderFeed();

  } catch (error) {
    console.error("ERRO AO GUARDAR:", error);

    toast("Não foi possível guardar.");
  }
}

/* COMENTÁRIOS */

function openComments(post) {
  if (!currentUser) {
    openAuth();
    return;
  }

  activeCommentPost = post;

  $("commentsDialog").showModal();

  listenComments(post.id);
}

function listenComments(postId) {
  if (stopComments) stopComments();

  $("commentsList").innerHTML =
    '<p class="loading">A carregar comentários...</p>';

  const commentsQuery = query(
    collection(db, "posts", postId, "comments"),
    orderBy("createdAt", "asc")
  );

  stopComments = onSnapshot(
    commentsQuery,
    snapshot => {
      const list = $("commentsList");

      if (snapshot.empty) {
        list.innerHTML =
          '<p class="empty">Ainda não existem comentários.</p>';

        return;
      }

      list.innerHTML = snapshot.docs.map(item => {
        const comment = item.data();

        return `
          <div class="comment">
            <strong>${safeText(comment.author || "Utilizador")}</strong>
            <p>${safeText(comment.text || "")}</p>
            <small>${formatDate(comment.createdAt)}</small>
          </div>
        `;
      }).join("");

    },
    error => {
      console.error("ERRO NOS COMENTÁRIOS:", error);

      $("commentsList").innerHTML =
        '<p class="empty">Erro ao carregar comentários.</p>';
    }
  );
}

async function sendComment(event) {
  event.preventDefault();

  if (!currentUser || !activeCommentPost) return;

  const text = $("commentInput").value.trim();

  if (!text) return;

  try {
    await addDoc(
      collection(db, "posts", activeCommentPost.id, "comments"),
      {
        uid: currentUser.uid,
        author: currentUser.displayName || currentUser.email,
        text,
        createdAt: serverTimestamp()
      }
    );

    $("commentInput").value = "";

    toast("Comentário enviado!");

  } catch (error) {
    console.error("ERRO AO ENVIAR COMENTÁRIO:", error);

    toast("Erro ao enviar comentário.");
  }
}

/* ENTRAR E CRIAR CONTA */

async function submitAuth(event) {
  event.preventDefault();

  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  const name = $("authName").value.trim();

  $("authMessage").textContent = "";

  if (!email || !password) {
    $("authMessage").textContent =
      "Preenche o email e a palavra-passe.";

    return;
  }

  if (authMode === "register" && !name) {
    $("authMessage").textContent =
      "Escreve o teu nome.";

    return;
  }

  $("authSubmit").disabled = true;
  $("authSubmit").textContent = "A processar...";

  try {
    if (authMode === "register") {
      const result = await createUserWithEmailAndPassword(
        auth,
        email,
        password
      );

      await updateProfile(result.user, {
        displayName: name
      });

      toast("Conta criada na FACEANGOLA!");

    } else {
      await signInWithEmailAndPassword(
        auth,
        email,
        password
      );

      toast("Sessão iniciada na FACEANGOLA!");
    }

    $("authDialog").close();
    $("authForm").reset();

  } catch (error) {
    console.error("ERRO FIREBASE NA AUTENTICAÇÃO:", error);

    $("authMessage").textContent =
      "Erro: " +
      (error.code || "desconhecido") +
      " — " +
      (error.message || "Sem detalhes");

  } finally {
    $("authSubmit").disabled = false;

    $("authSubmit").textContent =
      authMode === "register" ? "Criar conta" : "Entrar";
  }
}

/* RECUPERAR PALAVRA-PASSE */

async function recuperarPassword() {
  const email = $("authEmail").value.trim();

  if (!email) {
    $("authMessage").textContent =
      "Escreve primeiro o teu email.";

    $("authEmail").focus();

    return;
  }

  try {
    await sendPasswordResetEmail(auth, email);

    $("authMessage").textContent =
      "Se a conta estiver registada, receberás um email com o link de recuperação. Verifica também o spam.";

  } catch (error) {
    console.error("ERRO NA RECUPERAÇÃO:", error);

    $("authMessage").textContent =
      "Erro: " +
      (error.code || "desconhecido") +
      " — " +
      (error.message || "Sem detalhes");
  }
}

/* MENSAGENS DE ERRO */

function traduzErro(code) {
  const messages = {
    "auth/email-already-in-use":
      "Este email já está registado.",

    "auth/invalid-email":
      "O email não é válido.",

    "auth/weak-password":
      "A palavra-passe deve ter pelo menos 6 caracteres.",

    "auth/invalid-credential":
      "Email ou palavra-passe incorretos.",

    "auth/user-not-found":
      "Não existe uma conta com este email.",

    "auth/wrong-password":
      "A palavra-passe está incorreta.",

    "auth/network-request-failed":
      "Verifica a tua ligação à internet.",

    "auth/too-many-requests":
      "Muitas tentativas. Tenta novamente mais tarde.",

    "auth/operation-not-allowed":
      "O método de entrada por email e palavra-passe não está autorizado.",

    "auth/invalid-api-key":
      "A chave API do Firebase não é válida.",

    "auth/app-not-authorized":
      "Este domínio não está autorizado no Firebase.",

    "auth/configuration-not-found":
      "A configuração de autenticação não foi encontrada."
  };

  return messages[code] || "Ocorreu um erro: " + code;
}

/* LIGAÇÕES DO MENU */

on("menuToggle", "click", openMenu);
on("menuClose", "click", closeMenu);
on("menuBackdrop", "click", closeMenu);

on("homeLink", "click", event => {
  event.preventDefault();

  setView("feed");
});

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    setView(button.dataset.view);
  });
});

/* LIGAÇÕES DA AUTENTICAÇÃO */

on("menuLogin", "click", openAuth);
on("bannerLogin", "click", openAuth);

on("headerAvatar", "click", () => {
  currentUser ? setView("profile") : openAuth();
});

on("authSwitch", "click", () => {
  setAuthMode(
    authMode === "login" ? "register" : "login"
  );
});

on("authForm", "submit", submitAuth);

on("forgotPassword", "click", recuperarPassword);

on("logoutBtn", "click", async () => {
  try {
    await signOut(auth);

    closeMenu();
    setView("feed");

    toast("Sessão terminada.");

  } catch (error) {
    console.error("ERRO AO SAIR:", error);

    toast("Não foi possível sair.");
  }
});

/* PUBLICAÇÕES E COMENTÁRIOS */

on("publishBtn", "click", publishPost);
on("commentForm", "submit", sendComment);
on("searchInput", "input", renderFeed);

document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => {
    const dialog = $(button.dataset.close);

    if (dialog?.open) {
      dialog.close();
    }
  });
});

const commentsDialog = $("commentsDialog");

if (commentsDialog) {
  commentsDialog.addEventListener("close", () => {
    if (stopComments) {
      stopComments();
      stopComments = null;
    }

    activeCommentPost = null;
  });
}

/* INÍCIO DA FACEANGOLA */

setAuthMode("login");
setView("feed");

onAuthStateChanged(
  auth,
  user => {
    updateUserInterface(user);

    $("mainContent").hidden = false;

    listenPosts();

    if (!user) {
      openAuth();

    } else {
      const dialog = $("authDialog");

      if (dialog.open) {
        dialog.close();
      }
    }
  },
  error => {
    console.error("ERRO AO VERIFICAR SESSÃO:", error);

    toast("Erro na autenticação: " + error.code);
  }
);
