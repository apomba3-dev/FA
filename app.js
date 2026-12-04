import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, updateProfile, signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getFirestore, collection, addDoc, query, orderBy, onSnapshot,
  serverTimestamp, doc, updateDoc, arrayUnion, arrayRemove, getDoc,
  getDocs, where
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  getStorage, ref, uploadBytesResumable, getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = id => document.getElementById(id);
const configReady = firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith("COLOCA_") &&
  firebaseConfig.projectId && !firebaseConfig.projectId.startsWith("TEU-");
let app, auth, db, storage, currentUser = null, posts = [], activeFilter = "all";
let currentView = "feed", currentCommentPost = null, authMode = "login", deferredInstall = null;
let unsubscribePosts = null;

const toast = message => {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2800);
};
const initials = name => (name || "?").trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
const safe = value => String(value || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateLabel = timestamp => {
  if (!timestamp) return "Agora";
  const d = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return d.toLocaleString("pt-PT", {dateStyle:"medium",timeStyle:"short"});
};
function updateUserUI(user) {
  const name = user?.displayName || user?.email?.split("@")[0] || "Visitante";
  ["sideAvatar","headerAvatar","composerAvatar"].forEach(id => $(id).textContent = initials(name));
  $("sideName").textContent = name;
  $("sideEmail").textContent = user?.email || "Entra para começar";
  $("authBanner").hidden = !!user;
  $("sideAuthBtn").textContent = user ? "Terminar sessão" : "Entrar / Criar conta";
  $("logoutBtn").hidden = !user;
  $("composer").hidden = !user || currentView !== "feed";
}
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
  $("authSubmit").textContent = mode === "login" ? "Entrar" : "Criar conta";
  $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
  $("authMessage").textContent = "";
}
function fileKind(post) { return post.type === "music" ? "music" : post.type === "video" ? "video" : "text"; }

function renderFeed() {
  const term = $("searchInput").value.trim().toLowerCase();
  let shown = posts.filter(p => {
    const matchesFilter = activeFilter === "all" || p.type === activeFilter;
    const matchesView = currentView === "feed" || currentView === "profile" ||
      (currentView === "music" && p.type === "music") ||
      (currentView === "videos" && p.type === "video") ||
      (currentView === "saved" && currentUser && (p.savedBy || []).includes(currentUser.uid));
    const matchesSearch = !term || (p.text || "").toLowerCase().includes(term) ||
      (p.authorName || "").toLowerCase().includes(term) || (p.fileName || "").toLowerCase().includes(term);
    const matchesProfile = currentView !== "profile" || p.uid === currentUser?.uid;
    return matchesFilter && matchesView && matchesSearch && matchesProfile;
  });
  $("resultCount").textContent = `${shown.length} publicação(ões)`;
  if (!shown.length) {
    $("feed").innerHTML = `<div class="empty-state"><div class="empty-icon">✦</div><h3>Nada por aqui ainda</h3><p>Quando houver publicações nesta secção, aparecerão aqui.</p></div>`;
    return;
  }
  $("feed").innerHTML = shown.map(p => {
    const liked = currentUser && (p.likes || []).includes(currentUser.uid);
    const saved = currentUser && (p.savedBy || []).includes(currentUser.uid);
    let media = "";
    if (p.type === "music" && p.mediaUrl) media = `<div class="audio-panel"><div class="audio-art">♫</div><div class="audio-info"><strong>${safe(p.fileName || "Faixa de áudio")}</strong><small>Áudio partilhado na FA</small><audio controls preload="metadata" src="${safe(p.mediaUrl)}"></audio></div></div>`;
    if (p.type === "video" && p.mediaUrl) media = `<video class="media-player" controls playsinline preload="metadata" src="${safe(p.mediaUrl)}"></video>`;
    const download = p.allowDownload && p.mediaUrl ? `<a class="action-btn download" href="${safe(p.mediaUrl)}" download="${safe(p.fileName || "FA-media")}" target="_blank" rel="noopener">⇩ Baixar</a>` : "";
    return `<article class="post card" data-post="${p.id}">
      <div class="post-head"><div class="avatar">${safe(initials(p.authorName))}</div><div class="post-author"><strong>${safe(p.authorName || "Utilizador FA")}</strong><small>${dateLabel(p.createdAt)}</small></div>${p.uid === currentUser?.uid ? `<span class="post-menu" title="A tua publicação">•••</span>` : ""}</div>
      ${p.text ? `<p class="post-text">${safe(p.text)}</p>` : ""}
      ${media}
      <div class="post-actions">
        <button class="action-btn ${liked ? "liked" : ""}" data-action="like" data-id="${p.id}">${liked ? "♥ Gostaste" : "♡ Gostar"} · ${(p.likes || []).length}</button>
        <button class="action-btn" data-action="comments" data-id="${p.id}">◯ Comentar · ${(p.comments || []).length}</button>
        <button class="action-btn ${saved ? "liked" : ""}" data-action="save" data-id="${p.id}">${saved ? "▣ Guardado" : "▱ Guardar"}</button>
        ${download}
      </div>
    </article>`;
  }).join("");
}
function setView(view) {
  currentView = view;
  const titles = {feed:["Descobre o que está a acontecer.","Música, vídeos e pessoas num só lugar."],music:["Música para descobrir.","Ouve faixas partilhadas pela comunidade."],videos:["Vídeos da comunidade.","Assiste e descobre novos criadores."],saved:["A tua biblioteca.","Conteúdos que escolheste guardar."],profile:["As tuas publicações.","O que partilhaste com a comunidade."]};
  $("viewTitle").textContent = titles[view][0];
  $("viewSubtitle").textContent = titles[view][1];
  document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
  $("composer").hidden = !currentUser || view !== "feed";
  renderFeed();
}
function listenPosts() {
  if (unsubscribePosts) unsubscribePosts();
  const q = query(collection(db,"posts"), orderBy("createdAt","desc"));
  unsubscribePosts = onSnapshot(q, snap => {
    posts = snap.docs.map(d => ({id:d.id,...d.data()}));
    renderFeed();
  }, err => { console.error(err); toast("Não foi possível carregar publicações. Verifica as regras do Firestore."); });
}
async function uploadMedia(file) {
  const max = file.type.startsWith("video/") ? 100 * 1024 * 1024 : 25 * 1024 * 1024;
  if (file.size > max) throw new Error(file.type.startsWith("video/") ? "O vídeo ultrapassa 100 MB." : "O áudio ultrapassa 25 MB.");
  const cleanName = file.name.replace(/[^\w.\-]/g,"_");
  const path = `uploads/${currentUser.uid}/${Date.now()}_${cleanName}`;
  const task = uploadBytesResumable(ref(storage,path),file,{contentType:file.type});
  return new Promise((resolve,reject)=>{
    task.on("state_changed", snap => {
      $("uploadProgress").hidden = false;
      $("uploadProgress").firstElementChild.style.width = `${snap.bytesTransferred/snap.totalBytes*100}%`;
    }, reject, async()=>resolve(await getDownloadURL(task.snapshot.ref)));
  });
}
async function publish() {
  if (!currentUser) return openAuth();
  const text = $("postText").value.trim();
  const audio = $("musicFile").files[0], video = $("videoFile").files[0];
  if (audio && video) return toast("Escolhe apenas um ficheiro por publicação.");
  if (!text && !audio && !video) return toast("Escreve algo ou escolhe um ficheiro.");
  const file = audio || video;
  $("publishBtn").disabled = true;
  try {
    let mediaUrl = "";
    if (file) mediaUrl = await uploadMedia(file);
    await addDoc(collection(db,"posts"),{
      uid:currentUser.uid, authorName:currentUser.displayName || currentUser.email.split("@")[0],
      text, type:audio?"music":video?"video":"text", mediaUrl,
      fileName:file?.name || "", allowDownload:true, likes:[], savedBy:[], comments:[],
      createdAt:serverTimestamp()
    });
    $("postText").value = ""; $("musicFile").value = ""; $("videoFile").value = "";
    $("selectedFile").textContent = "Nenhum ficheiro selecionado";
    $("uploadProgress").hidden = true; toast("Publicação partilhada com sucesso!");
  } catch(e) { console.error(e); toast(e.message || "Erro ao publicar."); }
  finally { $("publishBtn").disabled = false; }
}
async function mutatePost(id, action) {
  if (!currentUser) return openAuth();
  const postRef = doc(db,"posts",id), p = posts.find(x=>x.id===id);
  if (!p) return;
  const field = action === "like" ? "likes" : "savedBy";
  const arr = p[field] || [], has = arr.includes(currentUser.uid);
  try { await updateDoc(postRef,{[field]:has?arrayRemove(currentUser.uid):arrayUnion(currentUser.uid)}); }
  catch(e){console.error(e);toast("Não foi possível atualizar. Verifica as regras do Firestore.");}
}
async function openComments(id) {
  currentCommentPost = id;
  $("commentsDialog").showModal();
  const p = posts.find(x=>x.id===id);
  const comments = p?.comments || [];
  $("commentsList").innerHTML = comments.length ? comments.map(c=>`<div class="comment"><strong>${safe(c.name)}</strong>${safe(c.text)}</div>`).join("") : `<p class="muted">Ainda não há comentários.</p>`;
}
async function sendComment(event) {
  event.preventDefault();
  if (!currentUser) return openAuth();
  const text = $("commentInput").value.trim();
  if (!text || !currentCommentPost) return;
  const p = posts.find(x=>x.id===currentCommentPost);
  try {
    await updateDoc(doc(db,"posts",currentCommentPost),{comments:arrayUnion({uid:currentUser.uid,name:currentUser.displayName || currentUser.email.split("@")[0],text,createdAt:Date.now()})});
    $("commentInput").value = ""; openComments(currentCommentPost);
  } catch(e){console.error(e);toast("Não foi possível comentar.");}
}
async function authSubmit(event) {
  event.preventDefault();
  $("authSubmit").disabled = true;
  try {
    const email = $("email").value.trim(), password = $("password").value;
    if (authMode === "register") {
      const name = $("displayName").value.trim();
      if (!name) throw new Error("Escreve o teu nome.");
      const result = await createUserWithEmailAndPassword(auth,email,password);
      await updateProfile(result.user,{displayName:name});
      updateUserUI(auth.currentUser);
      toast("Conta criada! Bem-vindo à FA.");
    } else {
      await signInWithEmailAndPassword(auth,email,password);
      toast("Sessão iniciada.");
    }
    $("authDialog").close();
  } catch(e) {
    const messages = {"auth/email-already-in-use":"Este email já está registado.","auth/invalid-email":"Email inválido.","auth/weak-password":"A palavra-passe deve ter pelo menos 6 caracteres.","auth/invalid-credential":"Email ou palavra-passe incorretos.","auth/network-request-failed":"Verifica a tua ligação à internet."};
    $("authMessage").textContent = messages[e.code] || e.message || "Não foi possível entrar.";
  } finally {$("authSubmit").disabled = false;}
}

if (!configReady) {
  $("feed").innerHTML = `<div class="empty-state"><div class="empty-icon">⚙</div><h3>Configura o Firebase</h3><p>Abre <b>firebase-config.js</b>, coloca os dados do teu projeto Firebase e volta a carregar esta página.</p></div>`;
  $("authBanner").hidden = false;
} else {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app); db = getFirestore(app); storage = getStorage(app);
  onAuthStateChanged(auth,user=>{
    currentUser=user; updateUserUI(user); listenPosts();
    if(user) $("authDialog").close();
  });
}
$("year").textContent = new Date().getFullYear();
$("openComposer").addEventListener("click",()=>{if(!currentUser)openAuth();else{$("composer").hidden=false;$("postText").focus();}});
$("sideAuthBtn").addEventListener("click",()=>currentUser?signOut(auth):openAuth());
$("bannerAuthBtn").addEventListener("click",openAuth);
$("loginTab").addEventListener("click",()=>setAuthMode("login"));
$("registerTab").addEventListener("click",()=>setAuthMode("register"));
$("authForm").addEventListener("submit",authSubmit);
$("logoutBtn").addEventListener("click",()=>signOut(auth).then(()=>{$("authDialog").close();toast("Sessão terminada.");}));
$("publishBtn").addEventListener("click",publish);
$("commentForm").addEventListener("submit",sendComment);
$("searchInput").addEventListener("input",renderFeed);
$("musicFile").addEventListener("change",e=>{if(e.target.files[0]){$("videoFile").value="";$("selectedFile").textContent=e.target.files[0].name;}});
$("videoFile").addEventListener("change",e=>{if(e.target.files[0]){$("musicFile").value="";$("selectedFile").textContent=e.target.files[0].name;}});
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>setView(b.dataset.view)));
document.querySelectorAll("[data-filter]").forEach(b=>b.addEventListener("click",()=>{activeFilter=b.dataset.filter;document.querySelectorAll("[data-filter]").forEach(x=>x.classList.toggle("active",x===b));renderFeed();}));
$("feed").addEventListener("click",e=>{
  const btn=e.target.closest("[data-action]"); if(!btn)return;
  const {action,id}=btn.dataset;
  if(action==="like"||action==="save")mutatePost(id,action);
  if(action==="comments")openComments(id);
});
$("headerAvatar").addEventListener("click",()=>currentUser?setView("profile"):openAuth());
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredInstall=e;$("installBtn").hidden=false;});
$("installBtn").addEventListener("click",async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;$("installBtn").hidden=true;});
if("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js").catch(console.warn);
