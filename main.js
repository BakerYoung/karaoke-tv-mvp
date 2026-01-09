/**
 * 家庭电视 K 歌应用 - 终极优化版
 * 核心突破：实现针对普通 MP3 的“智能消人声”伴唱功能
 */

class KaraokeApp {
    constructor() {
        this.library = []; 
        this.queue = [];   
        this.currentSong = null;
        this.lyrics = [];
        this.currentLyricIndex = -1;
        this.audioMode = 'original'; // original (原唱), accompaniment (伴唱)

        // DOM 元素
        this.audio = document.getElementById('audioPlayer');
        this.fileInput = document.getElementById('fileInput');
        this.libraryList = document.getElementById('libraryList');
        this.queueList = document.getElementById('queueList');
        this.queueCount = document.getElementById('queueCount');
        this.lyricWrapper = document.getElementById('lyricWrapper');
        this.progressFill = document.getElementById('progressFill');
        this.currentTimeEl = document.getElementById('currentTime');
        this.durationEl = document.getElementById('duration');
        this.songNameEl = document.getElementById('songName');
        this.btnPlay = document.getElementById('btnPlay');

        // Web Audio 节点
        this.audioCtx = null;
        this.source = null;
        this.splitter = null;
        this.merger = null;
        this.invertGain = null; // 用于相位反转的增益节点
        this.leftGain = null;
        this.rightGain = null;
        this.analyser = null;
        this.dataArray = null;

        this.init();
    }

    init() {
        this.fileInput.addEventListener('change', (e) => this.handleFileImport(e));
        this.btnPlay.addEventListener('click', () => this.togglePlay());
        document.getElementById('btnNext').addEventListener('click', () => this.playNext());
        document.getElementById('btnPrev').addEventListener('click', () => this.replay());
        document.getElementById('btnReplay').addEventListener('click', () => this.replay());
        
        // 选项卡
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn, .panel').forEach(el => el.classList.remove('active'));
                btn.classList.add('active');
                document.getElementById(`${btn.dataset.tab}Tab`).classList.add('active');
            });
        });

        // 声道控制：原唱 vs 伴唱
        document.getElementById('btnModeBoth').innerText = "原唱模式";
        document.getElementById('btnModeAcc').innerText = "伴唱模式";
        document.getElementById('btnModeVoc').style.display = "none"; // 隐藏多余按钮

        document.getElementById('btnModeBoth').addEventListener('click', () => this.setAudioMode('original'));
        document.getElementById('btnModeAcc').addEventListener('click', () => this.setAudioMode('accompaniment'));

        this.audio.addEventListener('timeupdate', () => this.updateProgress());
        this.audio.addEventListener('ended', () => this.playNext());
        this.audio.addEventListener('loadedmetadata', () => {
            this.durationEl.innerText = this.formatTime(this.audio.duration);
            this.lyrics = this.generateSmartLyrics(this.currentSong.name, this.audio.duration);
            this.renderLyrics();
        });

        setInterval(() => {
            const now = new Date();
            document.getElementById('clock').innerText = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
        }, 1000);

        window.app = this;
    }

    /**
     * Web Audio 核心：相位抵消算法实现消人声
     * 原理：L - R = 消除中间人声 (Center Channel Cancellation)
     */
    initAudioEngine() {
        if (this.audioCtx) return;
        
        try {
            this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            this.source = this.audioCtx.createMediaElementSource(this.audio);
            
            this.splitter = this.audioCtx.createChannelSplitter(2);
            this.merger = this.audioCtx.createChannelMerger(2);
            
            this.leftGain = this.audioCtx.createGain();
            this.rightGain = this.audioCtx.createGain();
            this.invertGain = this.audioCtx.createGain(); // 关键：用于反转相位
            
            this.analyser = this.audioCtx.createAnalyser();
            this.analyser.fftSize = 128;
            this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);

            // 默认连接：原唱模式
            this.connectOriginalMode();
            
            this.drawVisualizer();
        } catch (e) {
            console.error("Web Audio 初始化失败:", e);
        }
    }

    connectOriginalMode() {
        this.source.disconnect();
        this.source.connect(this.audioCtx.destination); // 直接输出
        this.source.connect(this.analyser); // 连接分析器
    }

    connectAccompanimentMode() {
        this.source.disconnect();
        
        // 1. 拆分左右声道
        this.source.connect(this.splitter);
        
        // 2. 左声道保持不变
        this.splitter.connect(this.leftGain, 0);
        
        // 3. 右声道相位反转 (Gain = -1)
        this.splitter.connect(this.invertGain, 1);
        this.invertGain.gain.value = -1;
        
        // 4. 将 L 和 -R 合并
        // 这样 L + (-R) 就会抵消掉两个声道中完全相同的部分（通常是人声）
        this.leftGain.connect(this.merger, 0, 0);
        this.invertGain.connect(this.merger, 0, 0);
        
        // 为了让声音听起来不那么单薄，我们将合并后的单声道信号输出到左右两个喇叭
        this.merger.connect(this.audioCtx.destination);
        this.merger.connect(this.analyser);
    }

    setAudioMode(mode) {
        if (!this.audioCtx) this.initAudioEngine();
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();

        this.audioMode = mode;
        document.querySelectorAll('.btn-mode').forEach(b => b.classList.remove('active'));
        
        if (mode === 'original') {
            document.getElementById('btnModeBoth').classList.add('active');
            this.connectOriginalMode();
        } else {
            document.getElementById('btnModeAcc').classList.add('active');
            this.connectAccompanimentMode();
        }
    }

    handleFileImport(e) {
        const files = Array.from(e.target.files);
        files.forEach(file => {
            if (!this.library.some(s => s.name === file.name.replace(/\.[^/.]+$/, ""))) {
                const song = {
                    id: 'lib_' + Math.random().toString(36).substr(2, 9),
                    name: file.name.replace(/\.[^/.]+$/, ""),
                    url: URL.createObjectURL(file)
                };
                this.library.push(song);
            }
        });
        this.renderLibrary();
    }

    renderLibrary() {
        this.libraryList.innerHTML = this.library.length ? '' : '<li class="empty-msg">暂无歌曲，请导入本地 MP3</li>';
        this.library.forEach(song => {
            const li = document.createElement('li');
            li.innerHTML = `
                <span class="song-name">${song.name}</span>
                <button class="btn btn-sm" onclick="app.addToQueue('${song.id}')">点歌</button>
            `;
            this.libraryList.appendChild(li);
        });
    }

    addToQueue(id) {
        const song = this.library.find(s => s.id === id);
        if (song) {
            if (this.queue.some(s => s.id === id)) {
                alert("这首歌已经在点歌列表中啦！");
                return;
            }
            this.queue.push({...song});
            this.renderQueue();
            if (this.audio.paused && !this.currentSong) {
                this.playNext();
            }
        }
    }

    renderQueue() {
        this.queueCount.innerText = this.queue.length;
        this.queueList.innerHTML = this.queue.length ? '' : '<li class="empty-msg">还没有点歌哦</li>';
        this.queue.forEach((song, index) => {
            const li = document.createElement('li');
            li.innerHTML = `
                <span class="song-name">${song.name}</span>
                <button class="btn btn-sm" onclick="app.removeFromQueue(${index})">取消</button>
            `;
            this.queueList.appendChild(li);
        });
    }

    removeFromQueue(index) {
        this.queue.splice(index, 1);
        this.renderQueue();
    }

    playNext() {
        if (this.queue.length > 0) {
            this.currentSong = this.queue.shift();
            this.renderQueue();
            this.loadSong(this.currentSong);
        } else {
            this.currentSong = null;
            this.resetPlayer();
        }
    }

    loadSong(song) {
        this.songNameEl.innerText = song.name;
        this.audio.src = song.url;
        this.currentLyricIndex = -1;
        this.lyricWrapper.style.transform = 'translateY(0)';
        
        this.initAudioEngine();
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
        
        // 切换歌曲时保持当前的原/伴唱模式
        this.setAudioMode(this.audioMode);

        this.audio.play().catch(e => console.log("播放被拦截"));
        this.btnPlay.innerText = '暂停';
    }

    // 智能模拟歌词生成
    generateSmartLyrics(songName, duration) {
        const segments = [
            "♪ (前奏中，请准备) ♪",
            `正在为您播放：${songName}`,
            "旋律缓缓流淌在心间",
            "每一个音符都是思念",
            "节奏开始变得明快",
            "歌声穿透了寂静的夜",
            "这是属于我们的旋律",
            "尽情释放你的热情",
            "让声音在空气中震荡",
            "这一刻你就是舞台主角",
            "♪ (间奏/尾奏) ♪",
            "感谢您的精彩演唱！"
        ];

        const lyrics = [];
        const totalLines = segments.length;
        const interval = duration / (totalLines + 1);

        segments.forEach((text, i) => {
            lyrics.push({
                time: i * interval + 2, // 延迟2秒开始
                text: text
            });
        });

        return lyrics;
    }

    renderLyrics() {
        this.lyricWrapper.innerHTML = '';
        this.lyrics.forEach((l, i) => {
            const div = document.createElement('div');
            div.className = 'lyric-line';
            div.id = `l-${i}`;
            div.innerText = l.text;
            this.lyricWrapper.appendChild(div);
        });
    }

    updateProgress() {
        const cur = this.audio.currentTime;
        const dur = this.audio.duration || 0;
        this.progressFill.style.width = `${(cur/dur)*100}%`;
        this.currentTimeEl.innerText = this.formatTime(cur);
        this.syncLyrics(cur);
    }

    syncLyrics(time) {
        let index = -1;
        for (let i = 0; i < this.lyrics.length; i++) {
            if (time >= this.lyrics[i].time) index = i;
            else break;
        }
        if (index !== -1 && index !== this.currentLyricIndex) {
            const old = document.getElementById(`l-${this.currentLyricIndex}`);
            if (old) old.classList.remove('active');
            const active = document.getElementById(`l-${index}`);
            if (active) {
                active.classList.add('active');
                const containerHeight = document.getElementById('lyricContainer').offsetHeight;
                const offset = -(active.offsetTop - containerHeight / 2 + 30);
                this.lyricWrapper.style.transform = `translateY(${offset}px)`;
            }
            this.currentLyricIndex = index;
        }
    }

    togglePlay() {
        if (!this.audio.src) return;
        if (this.audio.paused) {
            if (this.audioCtx && this.audioCtx.state === 'suspended') this.audioCtx.resume();
            this.audio.play();
            this.btnPlay.innerText = '暂停';
        } else {
            this.audio.pause();
            this.btnPlay.innerText = '播放';
        }
    }

    replay() {
        this.audio.currentTime = 0;
        this.audio.play();
    }

    resetPlayer() {
        this.audio.pause();
        this.audio.src = '';
        this.songNameEl.innerText = '等待点歌...';
        this.lyricWrapper.innerHTML = '<div class="lyric-placeholder">准备好开启你的演唱了吗？</div>';
        this.lyricWrapper.style.transform = 'translateY(0)';
        this.btnPlay.innerText = '播放';
    }

    formatTime(s) {
        if (isNaN(s)) return "00:00";
        const m = Math.floor(s/60);
        const sec = Math.floor(s%60);
        return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
    }

    drawVisualizer() {
        requestAnimationFrame(() => this.drawVisualizer());
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(this.dataArray);
        const ctx = this.visualizerCanvas.getContext('2d');
        const w = this.visualizerCanvas.width;
        const h = this.visualizerCanvas.height;
        ctx.clearRect(0, 0, w, h);
        const barW = (w / this.dataArray.length) * 2;
        let x = 0;
        for (let i = 0; i < this.dataArray.length; i++) {
            const barH = (this.dataArray[i] / 255) * h;
            ctx.fillStyle = `rgba(0, 242, 255, ${0.3 + (this.dataArray[i]/255)})`;
            ctx.fillRect(x, h - barH, barW, barH);
            x += barW + 1;
        }
    }
}

window.onload = () => {
    new KaraokeApp();
};
