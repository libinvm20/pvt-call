/* ==========================================================================
   Us Call - Video Calling PWA Application Logic
   Vanilla JavaScript, WebRTC via PeerJS, PWA-ready
   ========================================================================== */

(function () {
  'use strict';

  // ==========================================================================
  // CONFIGURATION & CONSTANTS
  // ==========================================================================

  const CONFIG = {
    // PeerJS Configuration
    peer: {
      // Using PeerJS public server (for production, host your own signaling server)
      host: '0.peerjs.com',
      port: 443,
      path: '/',
      secure: true,
      // STUN/TURN servers for NAT traversal
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          // Metered.ca TURN servers (global relay)
          { urls: 'stun:stun.relay.metered.ca:80' },
          { urls: 'turn:global.relay.metered.ca:80', username: 'e0c7ad7b44d33521f13a7d2c', credential: 'd8PhvWjjbw0kr9mh' },
          { urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: 'e0c7ad7b44d33521f13a7d2c', credential: 'd8PhvWjjbw0kr9mh' },
          { urls: 'turn:global.relay.metered.ca:443', username: 'e0c7ad7b44d33521f13a7d2c', credential: 'd8PhvWjjbw0kr9mh' },
          { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: 'e0c7ad7b44d33521f13a7d2c', credential: 'd8PhvWjjbw0kr9mh' },
        ],
        iceCandidatePoolSize: 10,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      },
      debug: 2, // 0=none, 1=warn, 2=log
    },

    // Media Constraints
    media: {
      video: {
        facingMode: 'user', // 'user' = front, 'environment' = back
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30, max: 60 },
      },
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        sampleRate: 48000,
        channelCount: 2,
      },
    },

    // Local Storage Keys
    storage: {
      peerId: 'uscall_peer_id',
      customId: 'uscall_custom_id',
      facingMode: 'uscall_facing_mode',
    },

    // UI Timing
    ui: {
      toastDuration: 4000,
      ringtoneDuration: 30000,
      callTimeout: 30000,
      reconnectDelay: 2000,
      maxReconnectAttempts: 3,
    },
  };

  // ==========================================================================
  // UTILITY FUNCTIONS
  // ==========================================================================

  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => [...context.querySelectorAll(selector)];

  const createElement = (html) => {
    const template = document.createElement('template');
    template.innerHTML = html.trim();
    return template.content.firstElementChild;
  };

  const generateId = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let id = '';
    for (let i = 0; i < 8; i++) {
      id += chars[Math.floor(Math.random() * chars.length)];
    }
    return id;
  };

  const debounce = (fn, delay) => {
    let timeoutId;
    return (...args) => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => fn(...args), delay);
    };
  };

  // Parse URL query parameters for room sharing
  const getRoomFromUrl = () => {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room') || params.get('r');
    console.log('getRoomFromUrl - href:', window.location.href, 'search:', window.location.search, 'room:', room);
    return room;
  };

  const setRoomInUrl = (room) => {
    const url = new URL(window.location.href);
    if (room) {
      url.searchParams.set('room', room);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url);
  };

  // ==========================================================================
  // STATE MANAGEMENT
  // ==========================================================================

  const state = {
    // PeerJS
    peer: null,
    peerId: null,
    isPeerConnected: false,

    // Media
    localStream: null,
    currentFacingMode: 'user',
    audioEnabled: true,
    videoEnabled: true,

    // Call
    currentCall: null,
    remoteStream: null,
    callState: 'idle', // idle, calling, connecting, connected, ended, error
    incomingCall: null,
    callStartTime: null,
    callTimer: null,

    // UI
    localVideoMinimized: false,
    isDraggingPreview: false,
    dragOffset: { x: 0, y: 0 },

    // Ringtone
    audioContext: null,
    ringtoneOscillator: null,
    ringtoneGain: null,
  };

  // ==========================================================================
  // DOM ELEMENT REFERENCES
  // ==========================================================================

  const elements = {
    // Lobby
    lobby: $('#lobby'),
    myId: $('#my-id'),
    copyIdBtn: $('#copy-id-btn'),
    partnerIdInput: $('#partner-id'),
    callBtn: $('#call-btn'),
    callHint: $('#call-hint'),
    customIdInput: $('#custom-id'),
    setCustomIdBtn: $('#set-custom-id-btn'),

    // Waiting Room
    waitingRoom: $('#waiting-room'),
    roomName: $('#room-name'),
    waitingText: $('#waiting-text'),
    waitingLocalVideo: $('#waiting-local-video'),
    copyLinkBtn: $('#copy-link-btn'),
    leaveRoomBtn: $('#leave-room-btn'),

    // Lobby Room Indicator
    roomIndicator: $('#room-indicator'),
    lobbyRoomName: $('#lobby-room-name'),
    leaveRoomLobbyBtn: $('#leave-room-lobby-btn'),

    // Call View
    callView: $('#call-view'),
    remoteVideo: $('#remote-video'),
    localVideo: $('#local-video'),
    localVideoWrapper: $('#local-video-wrapper'),
    minimizeLocalBtn: $('#minimize-local-btn'),
    controlBar: $('#control-bar'),
    callStatusOverlay: $('#call-status-overlay'),
    connectingText: $('#connecting-text'),

    // Controls
    muteBtn: $('#mute-btn'),
    cameraBtn: $('#camera-btn'),
    flipCameraBtn: $('#flip-camera-btn'),
    endCallBtn: $('#end-call-btn'),

    // Incoming Modal
    incomingModal: $('#incoming-modal'),
    callerIdValue: $('#caller-id-value'),
    acceptBtn: $('#accept-btn'),
    declineBtn: $('#decline-btn'),

    // Status
    statusDot: $('#status-dot'),
    statusText: $('#status-text'),
    statusDetail: $('#status-detail'),
    statusIndicator: $('#status-indicator'),

    // Toast
    toastContainer: $('#toast-container'),
  };

  // ==========================================================================
  // MEDIA MANAGER
  // ==========================================================================

  const MediaManager = {
    async init(facingMode = 'user') {
      try {
        const constraints = {
          video: { ...CONFIG.media.video, facingMode },
          audio: CONFIG.media.audio,
        };

        state.localStream = await navigator.mediaDevices.getUserMedia(constraints);
        state.currentFacingMode = facingMode;
        state.audioEnabled = true;
        state.videoEnabled = true;

        // Update local video previews (both call view and waiting room)
        elements.localVideo.srcObject = state.localStream;
        if (elements.waitingLocalVideo) {
          elements.waitingLocalVideo.srcObject = state.localStream;
        }

        // Update button states
        this.updateButtonStates();

        // Listen for device changes
        navigator.mediaDevices.addEventListener('devicechange', this.handleDeviceChange.bind(this));

        return state.localStream;
      } catch (error) {
        console.error('Failed to get user media:', error);
        throw this.getMediaErrorMessage(error);
      }
    },

    getMediaErrorMessage(error) {
      switch (error.name) {
        case 'NotAllowedError':
        case 'PermissionDeniedError':
          return 'Camera and microphone access was denied. Please enable permissions in your browser settings and reload.';
        case 'NotFoundError':
        case 'DevicesNotFoundError':
          return 'No camera or microphone found. Please connect a device and try again.';
        case 'NotReadableError':
        case 'TrackStartError':
          return 'Camera or microphone is already in use by another application. Close other apps and try again.';
        case 'OverconstrainedError':
          return 'Camera constraints cannot be satisfied. Trying with default settings...';
        case 'AbortError':
          return 'Media access was aborted.';
        default:
          return `Media error: ${error.message}`;
      }
    },

    async handleDeviceChange() {
      // Re-apply constraints if current device is gone
      if (state.localStream) {
        const videoTracks = state.localStream.getVideoTracks();
        if (videoTracks.length > 0) {
          const currentTrack = videoTracks[0];
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoDevices = devices.filter(d => d.kind === 'videoinput');
          const currentDeviceExists = videoDevices.some(d => d.deviceId === currentTrack.getSettings().deviceId);

          if (!currentDeviceExists && videoDevices.length > 0) {
            // Current device gone, switch to first available
            await this.switchCamera(videoDevices[0].deviceId);
          }
        }
      }
    },

    async switchCamera(deviceId = null) {
      if (!state.localStream) return;

      try {
        // Stop current video track
        const currentVideoTrack = state.localStream.getVideoTracks()[0];
        if (currentVideoTrack) {
          currentVideoTrack.stop();
          state.localStream.removeTrack(currentVideoTrack);
        }

        // Determine new facing mode
        let newFacingMode = state.currentFacingMode === 'user' ? 'environment' : 'user';

        // If deviceId provided, use exact device
        const videoConstraints = deviceId
          ? { deviceId: { exact: deviceId } }
          : { facingMode: newFacingMode };

        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { ...CONFIG.media.video, ...videoConstraints },
          audio: false, // Keep existing audio
        });

        const newVideoTrack = newStream.getVideoTracks()[0];
        state.localStream.addTrack(newVideoTrack);
        state.currentFacingMode = newFacingMode;

        // Update local previews (both call view and waiting room)
        elements.localVideo.srcObject = state.localStream;
        if (elements.waitingLocalVideo) {
          elements.waitingLocalVideo.srcObject = state.localStream;
        }

        // Replace track in peer connection if in call
        if (state.currentCall && state.currentCall.peerConnection) {
          const sender = state.currentCall.peerConnection.getSenders()
            .find(s => s.track && s.track.kind === 'video');
          if (sender) {
            await sender.replaceTrack(newVideoTrack);
          }
        }

        // Store preference
        localStorage.setItem(CONFIG.storage.facingMode, newFacingMode);

        return newVideoTrack;
      } catch (error) {
        console.error('Failed to switch camera:', error);
        // Try to restore original track
        await this.init(state.currentFacingMode);
        throw error;
      }
    },

    toggleAudio() {
      if (!state.localStream) return false;

      const audioTracks = state.localStream.getAudioTracks();
      audioTracks.forEach(track => {
        track.enabled = !track.enabled;
      });
      state.audioEnabled = audioTracks[0]?.enabled ?? false;
      this.updateButtonStates();
      return state.audioEnabled;
    },

    toggleVideo() {
      if (!state.localStream) return false;

      const videoTracks = state.localStream.getVideoTracks();
      videoTracks.forEach(track => {
        track.enabled = !track.enabled;
      });
      state.videoEnabled = videoTracks[0]?.enabled ?? false;
      this.updateButtonStates();
      return state.videoEnabled;
    },

    updateButtonStates() {
      // Mute button
      elements.muteBtn.setAttribute('aria-pressed', !state.audioEnabled);
      elements.muteBtn.querySelector('.icon-mic').style.display = state.audioEnabled ? 'block' : 'none';
      elements.muteBtn.querySelector('.icon-mic-off').style.display = state.audioEnabled ? 'none' : 'block';

      // Camera button
      elements.cameraBtn.setAttribute('aria-pressed', !state.videoEnabled);
      elements.cameraBtn.querySelector('.icon-cam').style.display = state.videoEnabled ? 'block' : 'none';
      elements.cameraBtn.querySelector('.icon-cam-off').style.display = state.videoEnabled ? 'none' : 'block';
    },

    cleanup() {
      if (state.localStream) {
        state.localStream.getTracks().forEach(track => track.stop());
        state.localStream = null;
      }
      elements.localVideo.srcObject = null;
      elements.remoteVideo.srcObject = null;
    },
  };

  // ==========================================================================
  // PEER MANAGER
  // ==========================================================================

  const PeerManager = {
    // Initialize with specific ID (for room host) - returns Promise
    initWithRoom(roomId) {
      return new Promise((resolve, reject) => {
        // Destroy existing peer if any
        if (state.peer) {
          state.peer.destroy();
        }

        const options = {
          ...CONFIG.peer,
          config: CONFIG.peer.config,
          debug: CONFIG.peer.debug,
        };

        state.peer = new Peer(roomId, options);

        let resolved = false;

        state.peer.on('open', (id) => {
          if (resolved) return;
          resolved = true;
          state.peerId = id;
          state.isPeerConnected = true;
          elements.myId.textContent = id;
          elements.partnerIdInput.disabled = false;
          elements.callBtn.disabled = false;
          elements.callHint.textContent = 'Enter a partner ID to enable calling';
          UIController.setStatus('ready');
          this.savePeerId(id);
          this.setupPeerEvents();
          resolve(id);
        });

        state.peer.on('error', (error) => {
          if (resolved) return;
          if (error.type === 'unavailable-id') {
            resolved = true;
            state.peer.destroy();
            reject(new Error('Room host already exists'));
          } else {
            console.error('PeerJS error:', error);
            UIController.setStatus('error');
            UIController.showToast(`Connection error: ${error.message}`, 'error');
          }
        });

        // Timeout fallback
        setTimeout(() => {
          if (!resolved) {
            resolved = true;
            reject(new Error('PeerJS connection timeout'));
          }
        }, 10000);
      });
    },

    init(peerId = null) {
      // Destroy existing peer if any
      if (state.peer) {
        state.peer.destroy();
      }

      const options = {
        ...CONFIG.peer,
      };

      if (peerId) {
        options.config = CONFIG.peer.config;
        options.debug = CONFIG.peer.debug;
      }

      console.log('Initializing PeerJS with options:', {
        host: options.host,
        port: options.port,
        path: options.path,
        secure: options.secure,
        peerId: peerId || 'auto-generated',
      });

      state.peer = new Peer(peerId, options);
      this.setupPeerEvents();

      return state.peer;
    },

    setupPeerEvents() {
      state.peer.on('open', (id) => {
        console.log('PeerJS connected, ID:', id);
        state.peerId = id;
        state.isPeerConnected = true;
        elements.myId.textContent = id;
        elements.partnerIdInput.disabled = false;
        elements.callBtn.disabled = false;
        elements.callHint.textContent = 'Enter a partner ID to enable calling';
        UIController.setStatus('ready');
        this.savePeerId(id);
      });

      state.peer.on('connection', (conn) => {
        console.log('Data connection established:', conn.peer);
        this.setupConnection(conn);
      });

      state.peer.on('call', (call) => {
        console.log('Incoming call from:', call.peer);
        this.handleIncomingCall(call);
      });

      state.peer.on('close', () => {
        console.log('PeerJS connection closed');
        state.isPeerConnected = false;
        UIController.setStatus('ended');
        UIController.showToast('Connection closed', 'info');
      });

      state.peer.on('disconnected', () => {
        console.log('PeerJS disconnected, reconnecting...');
        state.isPeerConnected = false;
        UIController.setStatus('error');
        UIController.showToast('Disconnected. Reconnecting...', 'warning');
        state.peer.reconnect();
      });

      state.peer.on('error', (error) => {
        console.error('PeerJS error:', error);
        UIController.setStatus('error');
        UIController.showToast(`Connection error: ${error.message}`, 'error');

        if (error.type === 'unavailable-id') {
          // ID taken, generate new one
          this.init();
        }
      });
    },

    savePeerId(id) {
      try {
        localStorage.setItem(CONFIG.storage.peerId, id);
      } catch (e) {
        console.warn('Failed to save peer ID:', e);
      }
    },

    loadPeerId() {
      try {
        return localStorage.getItem(CONFIG.storage.peerId);
      } catch (e) {
        return null;
      }
    },

    setupConnection(conn) {
      conn.on('data', (data) => {
        // Handle data channel messages if needed
        console.log('Data received:', data);
      });
    },

    handleIncomingCall(call) {
      if (state.callState !== 'idle' && state.callState !== 'ended') {
        // Busy, reject
        call.close();
        return;
      }

      state.incomingCall = call;
      state.callState = 'incoming';

      // Show modal
      elements.callerIdValue.textContent = call.peer;
      UIController.showIncomingModal();

      // Play ringtone
      RingtoneManager.play();

      // Handle call close/error while waiting for accept
      call.on('close', () => {
        RingtoneManager.stop();
        UIController.hideIncomingModal();
        if (state.callState !== 'connected') {
          UIController.setStatus('ended');
          UIController.showToast('Call ended', 'info');
        }
        state.incomingCall = null;
      });

      call.on('error', (error) => {
        console.error('Incoming call error:', error);
        RingtoneManager.stop();
        UIController.hideIncomingModal();
        UIController.showToast(`Call error: ${error.message}`, 'error');
        state.callState = 'error';
        UIController.setStatus('error');
      });
    },

    async makeCall(partnerId) {
      if (!state.localStream) {
        throw new Error('Local media not initialized');
      }
      if (!state.isPeerConnected) {
        throw new Error('Not connected to signaling server');
      }

      console.log('Making call to:', partnerId);
      state.callState = 'calling';
      UIController.setStatus('calling');
      UIController.setConnectionDetail('Signaling…');
      UIController.showCallView();
      UIController.showCallStatus('Calling…');

      try {
        const call = state.peer.call(partnerId, state.localStream);
        state.currentCall = call;

        // Track ICE connection state
        const pc = call.peerConnection;
        if (pc) {
          pc.oniceconnectionstatechange = () => {
            const state = pc.iceConnectionState;
            console.log('ICE connection state:', state);
            switch (state) {
              case 'checking':
                UIController.setConnectionDetail('ICE: Checking…');
                break;
              case 'connected':
              case 'completed':
                UIController.setConnectionDetail('ICE: Connected ✓');
                break;
              case 'failed':
                UIController.setConnectionDetail('ICE: Failed');
                break;
              case 'disconnected':
                UIController.setConnectionDetail('ICE: Disconnected');
                break;
              case 'closed':
                UIController.setConnectionDetail('ICE: Closed');
                break;
            }
          };
        }

        const handleRemoteStream = (remoteStream) => {
          console.log('Call connected, got remote stream');
          state.remoteStream = remoteStream;
          elements.remoteVideo.srcObject = remoteStream;
          UIController.hideCallStatus();
          state.callState = 'connected';
          UIController.setStatus('connected');
          UIController.startCallTimer();
        };

        // Check if stream is already available (rare for outgoing calls, but safe)
        if (call.remoteStream) {
          handleRemoteStream(call.remoteStream);
        } else {
          call.on('stream', handleRemoteStream);
        }

        call.on('close', () => {
          console.log('Call closed');
          this.handleCallEnded();
        });

        call.on('error', (error) => {
          console.error('Call error:', error);
          UIController.showToast(`Call failed: ${error.message}`, 'error');
          this.handleCallEnded();
        });

        // Call timeout
        setTimeout(() => {
          if (state.callState === 'calling' || state.callState === 'connecting') {
            call.close();
            UIController.showToast('Call timed out - no answer', 'warning');
            this.handleCallEnded();
          }
        }, CONFIG.ui.callTimeout);

      } catch (error) {
        console.error('Failed to make call:', error);
        throw error;
      }
    },

    // Legacy method - kept for compatibility
    async answerCall(call, remoteStream) {
      console.warn('answerCall() is deprecated, using handleAcceptCall instead');
      try {
        console.log('Answering call from:', call.peer);
        state.currentCall = call;
        state.remoteStream = remoteStream || call.remoteStream;

        // Answer with local stream
        call.answer(state.localStream);

        // Set up remote video
        if (state.remoteStream) {
          elements.remoteVideo.srcObject = state.remoteStream;
        }

        // Handle incoming stream if not already present
        if (!state.remoteStream) {
          call.on('stream', (stream) => {
            state.remoteStream = stream;
            elements.remoteVideo.srcObject = stream;
          });
        }

        // Set up call event handlers
        call.on('close', () => {
          this.handleCallEnded();
        });

        call.on('error', (error) => {
          console.error('Call error:', error);
          UIController.showToast(`Call error: ${error.message}`, 'error');
          this.handleCallEnded();
        });

        state.callState = 'connected';
        UIController.setStatus('connected');
        UIController.hideCallStatus();
        UIController.startCallTimer();

      } catch (error) {
        console.error('Failed to answer call:', error);
        call.close();
        throw error;
      }
    },

    handleCallEnded() {
      if (state.callState === 'ended') return;

      state.callState = 'ended';
      UIController.setStatus('ended');
      UIController.setConnectionDetail(null);
      UIController.stopCallTimer();
      UIController.hideCallView();
      UIController.showToast('Call ended', 'info');

      if (state.currentCall) {
        state.currentCall.close();
        state.currentCall = null;
      }
      state.remoteStream = null;
      elements.remoteVideo.srcObject = null;
    },

    endCall() {
      if (state.currentCall) {
        state.currentCall.close();
      }
      this.handleCallEnded();
    },

    destroy() {
      if (state.peer) {
        state.peer.destroy();
        state.peer = null;
        state.isPeerConnected = false;
      }
    },
  };

  // ==========================================================================
  // RINGTONE MANAGER (Web Audio API)
  // ==========================================================================

  const RingtoneManager = {
    init() {
      try {
        state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        console.warn('Web Audio API not supported:', e);
      }
    },

    play() {
      if (!state.audioContext) return;

      // Resume context if suspended (browser policy)
      if (state.audioContext.state === 'suspended') {
        state.audioContext.resume();
      }

      // Create oscillator for ringtone
      state.ringtoneOscillator = state.audioContext.createOscillator();
      state.ringtoneGain = state.audioContext.createGain();

      state.ringtoneOscillator.type = 'sine';
      state.ringtoneOscillator.frequency.setValueAtTime(440, state.audioContext.currentTime); // A4
      state.ringtoneGain.gain.setValueAtTime(0.1, state.audioContext.currentTime);

      state.ringtoneOscillator.connect(state.ringtoneGain);
      state.ringtoneGain.connect(state.audioContext.destination);

      // Ring pattern: 1s on, 2s off
      const playRing = (time) => {
        state.ringtoneOscillator.frequency.setValueAtTime(440, time);
        state.ringtoneGain.gain.setValueAtTime(0.1, time);
        state.ringtoneGain.gain.setValueAtTime(0, time + 1);
        state.ringtoneOscillator.frequency.setValueAtTime(440, time + 1);

        // Schedule next ring
        if (state.ringtoneOscillator) {
          state.ringtoneOscillator.start(time + 3);
          state.ringtoneOscillator.onended = () => playRing(time + 3);
        }
      };

      state.ringtoneOscillator.start();
      playRing(state.audioContext.currentTime);
    },

    stop() {
      if (state.ringtoneOscillator) {
        try {
          state.ringtoneOscillator.stop();
          state.ringtoneOscillator.disconnect();
        } catch (e) {
          // Already stopped
        }
        state.ringtoneOscillator = null;
      }
      if (state.ringtoneGain) {
        state.ringtoneGain.disconnect();
        state.ringtoneGain = null;
      }
    },
  };

  // ==========================================================================
  // UI CONTROLLER
  // ==========================================================================

  const UIController = {
    init() {
      this.bindEvents();
      this.loadCustomId();
    },

    bindEvents() {
      // Copy ID
      elements.copyIdBtn.addEventListener('click', () => this.copyPeerId());

      // Call button
      elements.callBtn.addEventListener('click', () => this.handleCallClick());

      // Partner ID input
      elements.partnerIdInput.addEventListener('input', debounce(() => {
        const hasValue = elements.partnerIdInput.value.trim().length > 0;
        elements.callBtn.disabled = !hasValue;
        elements.callHint.textContent = hasValue ? '' : 'Enter a partner ID to enable calling';
      }, 100));

      // Custom ID
      elements.setCustomIdBtn.addEventListener('click', () => this.setCustomId());
      elements.customIdInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') this.setCustomId();
      });

      // Waiting Room
      elements.copyLinkBtn.addEventListener('click', () => this.copyRoomLink());
      elements.leaveRoomBtn.addEventListener('click', () => this.leaveRoom());

      // Lobby Room Indicator
      elements.leaveRoomLobbyBtn.addEventListener('click', () => this.leaveRoomFromLobby());

      // Call controls
      elements.muteBtn.addEventListener('click', () => MediaManager.toggleAudio());
      elements.cameraBtn.addEventListener('click', () => MediaManager.toggleVideo());
      elements.flipCameraBtn.addEventListener('click', () => this.handleFlipCamera());
      elements.endCallBtn.addEventListener('click', () => PeerManager.endCall());

      // Incoming call modal
      elements.acceptBtn.addEventListener('click', () => this.handleAcceptCall());
      elements.declineBtn.addEventListener('click', () => this.handleDeclineCall());

      // Minimize local video
      elements.minimizeLocalBtn.addEventListener('click', () => this.toggleMinimizeLocal());

      // Draggable local video
      this.setupDragAndDrop();

      // Keyboard shortcuts
      document.addEventListener('keydown', (e) => this.handleKeydown(e));

      // Page visibility
      document.addEventListener('visibilitychange', () => this.handleVisibilityChange());

      // Before unload
      window.addEventListener('beforeunload', () => PeerManager.destroy());
    },

    loadCustomId() {
      try {
        const customId = localStorage.getItem(CONFIG.storage.customId);
        if (customId) {
          elements.customIdInput.value = customId;
        }
      } catch (e) {
        console.warn('Failed to load custom ID:', e);
      }
    },

    saveCustomId(id) {
      try {
        localStorage.setItem(CONFIG.storage.customId, id);
      } catch (e) {
        console.warn('Failed to save custom ID:', e);
      }
    },

    copyPeerId() {
      const id = state.peerId;
      if (!id) return;

      // Create shareable URL with room parameter
      const shareUrl = `${window.location.origin}${window.location.pathname}?room=${id}`;

      navigator.clipboard.writeText(shareUrl).then(() => {
        elements.copyIdBtn.classList.add('copied');
        elements.copyIdBtn.querySelector('.btn-text').textContent = 'Copied!';
        this.showToast('Shareable link copied!', 'success');

        setTimeout(() => {
          elements.copyIdBtn.classList.remove('copied');
          elements.copyIdBtn.querySelector('.btn-text').textContent = 'Copy';
        }, 2000);
      }).catch(() => {
        // Fallback for older browsers - copy just the ID
        navigator.clipboard.writeText(id).then(() => {
          elements.copyIdBtn.classList.add('copied');
          elements.copyIdBtn.querySelector('.btn-text').textContent = 'Copied!';
          this.showToast('ID copied to clipboard', 'success');
        });
      });
    },

    copyRoomLink() {
      const room = state.peerId;
      if (!room) return;

      const shareUrl = `${window.location.origin}${window.location.pathname}?room=${room}`;

      navigator.clipboard.writeText(shareUrl).then(() => {
        elements.copyLinkBtn.classList.add('copied');
        elements.copyLinkBtn.querySelector('.btn-text').textContent = 'Copied!';
        this.showToast('Room link copied!', 'success');

        setTimeout(() => {
          elements.copyLinkBtn.classList.remove('copied');
          elements.copyLinkBtn.querySelector('.btn-text').textContent = 'Copy Room Link';
        }, 2000);
      }).catch(() => {
        navigator.clipboard.writeText(room).then(() => {
          elements.copyLinkBtn.classList.add('copied');
          elements.copyLinkBtn.querySelector('.btn-text').textContent = 'Copied!';
          this.showToast('Room ID copied to clipboard', 'success');
        });
      });
    },

    leaveRoom() {
      // Clear room from URL
      setRoomInUrl(null);
      // Re-initialize with auto-generated ID
      PeerManager.init();
      // Show lobby instead of waiting room
      this.hideWaitingRoom();
      this.showToast('Left room', 'info');
    },

    leaveRoomFromLobby() {
      // Clear room from URL
      setRoomInUrl(null);
      // Re-initialize with auto-generated ID
      PeerManager.init();
      // Hide room indicator
      this.hideRoomIndicator();
      this.showToast('Left room', 'info');
    },

    showWaitingRoom(roomName) {
      elements.lobby.classList.add('hidden');
      elements.callView.classList.add('hidden');
      elements.controlBar.classList.add('hidden');
      elements.waitingRoom.classList.remove('hidden');
      elements.roomName.textContent = roomName;
      elements.waitingText.textContent = 'Waiting for partner to join…';
      this.setStatus('ready');
      this.setConnectionDetail(null);
      this.hideRoomIndicator();
    },

    hideWaitingRoom() {
      elements.waitingRoom.classList.add('hidden');
      elements.lobby.classList.remove('hidden');
      this.setConnectionDetail(null);
    },

    showRoomIndicator(roomName) {
      elements.lobbyRoomName.textContent = roomName;
      elements.roomIndicator.classList.remove('hidden');
    },

    hideRoomIndicator() {
      elements.roomIndicator.classList.add('hidden');
      this.setConnectionDetail(null);
    },

    setCustomId() {
      const customId = elements.customIdInput.value.trim();
      if (!customId) {
        this.showToast('Please enter a custom ID', 'warning');
        return;
      }

      if (customId === state.peerId) {
        this.showToast('This is already your ID', 'info');
        return;
      }

      // Re-initialize peer with custom ID
      this.saveCustomId(customId);
      PeerManager.init(customId);
      setRoomInUrl(customId);
      this.showToast(`Using custom ID: ${customId} (shareable link updated)`, 'success');
    },

    handleCallClick() {
      const partnerId = elements.partnerIdInput.value.trim();
      if (!partnerId) {
        this.showToast('Please enter a partner ID', 'warning');
        return;
      }

      PeerManager.makeCall(partnerId).catch((error) => {
        this.showToast(`Failed to start call: ${error.message}`, 'error');
        this.setStatus('error');
        this.hideCallView();
      });
    },

    handleFlipCamera() {
      MediaManager.switchCamera().then(() => {
        this.showToast(`Switched to ${state.currentFacingMode === 'user' ? 'front' : 'back'} camera`, 'info');
      }).catch((error) => {
        this.showToast(`Failed to switch camera: ${error.message}`, 'error');
      });
    },

    handleAcceptCall() {
      if (!state.incomingCall) return;

      const call = state.incomingCall;
      state.incomingCall = null;

      this.showCallView();
      this.setStatus('connecting');
      this.setConnectionDetail('Answering…');
      this.showCallStatus('Connecting…');

      RingtoneManager.stop();

      // Answer the call FIRST (before hiding modal)
      console.log('Accepting call, calling call.answer()');
      call.answer(state.localStream);

      // Track ICE connection state
      const pc = call.peerConnection;
      if (pc) {
        pc.oniceconnectionstatechange = () => {
          const state = pc.iceConnectionState;
          console.log('ICE connection state:', state);
          switch (state) {
            case 'checking':
              UIController.setConnectionDetail('ICE: Checking…');
              break;
            case 'connected':
            case 'completed':
              UIController.setConnectionDetail('ICE: Connected ✓');
              break;
            case 'failed':
              UIController.setConnectionDetail('ICE: Failed');
              break;
            case 'disconnected':
              UIController.setConnectionDetail('ICE: Disconnected');
              break;
            case 'closed':
              UIController.setConnectionDetail('ICE: Closed');
              break;
          }
        };
      }

      // Handle remote stream - check if already available (PeerJS provides it immediately)
      const handleRemoteStream = (remoteStream) => {
        console.log('Call accepted, got remote stream');
        state.currentCall = call;
        state.remoteStream = remoteStream;
        elements.remoteVideo.srcObject = remoteStream;
        UIController.hideCallStatus();
        state.callState = 'connected';
        UIController.setStatus('connected');
        UIController.startCallTimer();
      };

      // Check if stream is already available on call object
      if (call.remoteStream) {
        console.log('Remote stream already available on call object');
        handleRemoteStream(call.remoteStream);
      } else {
        // Otherwise wait for stream event
        call.on('stream', handleRemoteStream);
      }

      // NOW hide modal (after answer)
      UIController.hideIncomingModal();

      call.on('close', () => {
        console.log('Call closed after accept');
        PeerManager.handleCallEnded();
      });

      call.on('error', (error) => {
        console.error('Call error after accept:', error);
        UIController.showToast(`Call error: ${error.message}`, 'error');
        PeerManager.handleCallEnded();
      });
    },

    handleDeclineCall() {
      if (state.incomingCall) {
        state.incomingCall.close();
        state.incomingCall = null;
      }
      RingtoneManager.stop();
      this.hideIncomingModal();
      this.setStatus('ready');
      this.showToast('Call declined', 'info');
    },

    toggleMinimizeLocal() {
      state.localVideoMinimized = !state.localVideoMinimized;
      elements.localVideoWrapper.classList.toggle('minimized', state.localVideoMinimized);
      elements.minimizeLocalBtn.setAttribute('aria-label', state.localVideoMinimized ? 'Expand preview' : 'Minimize preview');
    },

    setupDragAndDrop() {
      const wrapper = elements.localVideoWrapper;

      // Mouse events
      wrapper.addEventListener('mousedown', (e) => this.startDrag(e));
      document.addEventListener('mousemove', (e) => this.drag(e));
      document.addEventListener('mouseup', () => this.endDrag());

      // Touch events
      wrapper.addEventListener('touchstart', (e) => this.startDrag(e.touches[0]), { passive: false });
      document.addEventListener('touchmove', (e) => this.drag(e.touches[0]), { passive: false });
      document.addEventListener('touchend', () => this.endDrag());
    },

    startDrag(client) {
      if (state.localVideoMinimized) return;

      state.isDraggingPreview = true;
      const rect = elements.localVideoWrapper.getBoundingClientRect();
      state.dragOffset.x = client.clientX - rect.left;
      state.dragOffset.y = client.clientY - rect.top;
      elements.localVideoWrapper.classList.add('dragging');
      elements.localVideoWrapper.style.transition = 'none';
    },

    drag(client) {
      if (!state.isDraggingPreview) return;

      const maxX = window.innerWidth - elements.localVideoWrapper.offsetWidth - varSafeRight();
      const maxY = window.innerHeight - elements.localVideoWrapper.offsetHeight - 100 - varSafeBottom();

      let x = client.clientX - state.dragOffset.x;
      let y = client.clientY - state.dragOffset.y;

      x = Math.max(varSafeLeft(), Math.min(x, maxX));
      y = Math.max(0, Math.min(y, maxY));

      elements.localVideoWrapper.style.left = `${x}px`;
      elements.localVideoWrapper.style.right = 'auto';
      elements.localVideoWrapper.style.top = `${y}px`;
      elements.localVideoWrapper.style.bottom = 'auto';
    },

    endDrag() {
      if (!state.isDraggingPreview) return;
      state.isDraggingPreview = false;
      elements.localVideoWrapper.classList.remove('dragging');
      elements.localVideoWrapper.style.transition = '';
    },

    handleKeydown(e) {
      if (state.callState === 'connected') {
        switch (e.key) {
          case 'm':
          case 'M':
            e.preventDefault();
            MediaManager.toggleAudio();
            break;
          case 'v':
          case 'V':
            e.preventDefault();
            MediaManager.toggleVideo();
            break;
          case 'c':
          case 'C':
            e.preventDefault();
            this.handleFlipCamera();
            break;
          case 'Escape':
            PeerManager.endCall();
            break;
        }
      }
    },

    handleVisibilityChange() {
      if (document.hidden && state.callState === 'connected') {
        // Keep call alive, just mute video locally
        MediaManager.toggleVideo();
      }
    },

    showCallView() {
      elements.lobby.classList.add('hidden');
      elements.callView.classList.remove('hidden');
      elements.controlBar.classList.remove('hidden');
      state.localVideoMinimized = false;
      elements.localVideoWrapper.classList.remove('minimized');
    },

    hideCallView() {
      elements.callView.classList.add('hidden');
      elements.controlBar.classList.add('hidden');
      elements.lobby.classList.remove('hidden');
      this.hideCallStatus();
    },

    showCallStatus(text) {
      elements.connectingText.textContent = text;
      elements.callStatusOverlay.classList.remove('hidden');
    },

    hideCallStatus() {
      elements.callStatusOverlay.classList.add('hidden');
    },

    showIncomingModal() {
      elements.incomingModal.showModal();
    },

    hideIncomingModal() {
      elements.incomingModal.close();
    },

    setStatus(status) {
      elements.statusIndicator.dataset.state = status;
      const statusTexts = {
        ready: 'Ready',
        calling: 'Calling…',
        connecting: 'Connecting…',
        connected: 'Connected',
        ended: 'Call Ended',
        error: 'Error',
      };
      elements.statusText.textContent = statusTexts[status] || status;
    },

    setConnectionDetail(detail) {
      if (detail) {
        elements.statusDetail.textContent = detail;
        elements.statusDetail.classList.add('visible');
      } else {
        elements.statusDetail.classList.remove('visible');
      }
    },

    startCallTimer() {
      state.callStartTime = Date.now();
      state.callTimer = setInterval(() => this.updateCallTimer(), 1000);
      this.updateCallTimer();
    },

    updateCallTimer() {
      if (!state.callStartTime) return;
      const elapsed = Math.floor((Date.now() - state.callStartTime) / 1000);
      const mins = Math.floor(elapsed / 60).toString().padStart(2, '0');
      const secs = (elapsed % 60).toString().padStart(2, '0');
      elements.connectingText.textContent = `${mins}:${secs}`;
      elements.callStatusOverlay.classList.remove('hidden');
    },

    stopCallTimer() {
      if (state.callTimer) {
        clearInterval(state.callTimer);
        state.callTimer = null;
      }
      state.callStartTime = null;
    },

    showToast(message, type = 'info') {
      const toast = createElement(`
        <div class="toast ${type}" role="alert">
          <span>${message}</span>
        </div>
      `);

      elements.toastContainer.appendChild(toast);

      setTimeout(() => {
        toast.classList.add('removing');
        toast.addEventListener('animationend', () => toast.remove());
      }, CONFIG.ui.toastDuration);
    },
  };

  // Safe area helpers
  function varSafeLeft() { return parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safe-left')) || 0; }
  function varSafeRight() { return parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safe-right')) || 0; }
  function varSafeBottom() { return parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 0; }

  // ==========================================================================
  // SERVICE WORKER REGISTRATION
  // ==========================================================================

  async function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.register('sw.js', { scope: './' });
        console.log('Service Worker registered:', registration.scope);

        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              UIController.showToast('New version available. Refresh to update.', 'info');
            }
          });
        });
      } catch (error) {
        console.warn('Service Worker registration failed:', error);
      }
    }
  }

  // ==========================================================================
  // APPLICATION INITIALIZATION
  // ==========================================================================

  async function initApp() {
    console.log('Us Call - Initializing...');

    // Initialize UI
    UIController.init();

    // Initialize Ringtone
    RingtoneManager.init();

    // Check for room parameter in URL (e.g., ?room=lover)
    const urlRoom = getRoomFromUrl();

    // Load saved peer ID or generate new
    const savedPeerId = PeerManager.loadPeerId();
    const savedFacingMode = localStorage.getItem(CONFIG.storage.facingMode) || 'user';
    state.currentFacingMode = savedFacingMode;

    // Initialize Media first (needed for calls)
    try {
      await MediaManager.init(savedFacingMode);
    } catch (error) {
      UIController.setStatus('error');
      UIController.showToast(error.message || 'Failed to access camera/microphone', 'error');
    }

    // Initialize PeerJS with room handling
    await initializePeerWithRoom(urlRoom, savedPeerId);

    // Register Service Worker
    await registerServiceWorker();

    // Handle PWA install prompt
    let deferredPrompt;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
    });

    console.log('Us Call - Ready');
  }

  // Initialize PeerJS with simple room logic
  // ?room=X → try to use X as peer ID
  // If X taken → generate random ID, pre-fill partner=X
  async function initializePeerWithRoom(urlRoom, savedPeerId) {
    console.log('initializePeerWithRoom called with urlRoom:', urlRoom);
    
    if (urlRoom) {
      // Try to register with room name as peer ID
      try {
        await PeerManager.initWithRoom(urlRoom);
        // Success - we're the host (first in room)
        UIController.saveCustomId(urlRoom);
        elements.customIdInput.value = urlRoom;
        setRoomInUrl(urlRoom);
        UIController.showWaitingRoom(urlRoom);
        UIController.showToast(`Hosting room: ${urlRoom}`, 'success');
      } catch (error) {
        // ID taken - we're a guest
        console.log('Room host exists, joining as guest:', error.message);
        PeerManager.init(); // Random ID
        // Pre-fill partner ID with room name so guest can call host
        elements.partnerIdInput.value = urlRoom;
        elements.callBtn.disabled = false;
        elements.callHint.textContent = `Call host: ${urlRoom}`;
        UIController.showToast(`Joining room: ${urlRoom} (host already there)`, 'info');
        UIController.hideWaitingRoom();
        UIController.showRoomIndicator(urlRoom);
      }
    } else {
      console.log('No room parameter in URL, showing lobby');
      // No room parameter - normal lobby with saved or random ID
      PeerManager.init(savedPeerId);
      UIController.hideWaitingRoom();
      UIController.hideRoomIndicator();
    }
  }

  // Start the app when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }

  // Expose for debugging
  window.UsCall = {
    state,
    PeerManager,
    MediaManager,
    UIController,
    RingtoneManager,
  };
})();