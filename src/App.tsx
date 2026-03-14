import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  deleteDoc, 
  doc, 
  serverTimestamp, 
  orderBy,
  getDocFromServer,
  updateDoc,
  setDoc
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { useDropzone } from 'react-dropzone';
import { 
  Upload, 
  File, 
  Image as ImageIcon, 
  Trash2, 
  Download, 
  Search, 
  Plus, 
  Cloud,
  FileText,
  MoreVertical,
  Shield,
  Clock,
  HardDrive,
  Music,
  Video,
  Play,
  Zap,
  Users,
  LogOut,
  Lock,
  Unlock,
  EyeOff,
  Eye,
  Sparkles,
  Bot,
  ChevronDown,
  Star,
  PlusSquare,
  Type,
  Palette,
  Layout,
  Settings,
  HelpCircle,
  Database,
  Trash
} from 'lucide-react';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import * as fflate from 'fflate';

import { auth, db, signInWithGoogle, logout, signInWithGooglePhotos, switchAccount } from './firebase';
import { GoogleAuthProvider } from 'firebase/auth';
import { cn, formatBytes } from './lib/utils';
import { AIAssistant } from './components/AIAssistant';

// --- Types ---

interface FileRecord {
  id: string;
  name: string;
  type: string;
  size: number;
  content: string;
  ownerId: string;
  createdAt: any;
  isPublic?: boolean;
  isHidden?: boolean;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: any;
}

// --- Components ---

const ErrorBoundary = ({ children }: { children: React.ReactNode }) => {
  const [hasError, setHasError] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const handleError = (e: ErrorEvent) => {
      if (e.error?.message?.includes('Firestore Error')) {
        setHasError(true);
        try {
          const info = JSON.parse(e.error.message);
          setErrorMsg(info.error || 'Permission denied');
        } catch {
          setErrorMsg(e.error.message);
        }
      }
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  if (hasError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-zinc-200 p-8 text-center">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto mb-6">
            <Shield className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-semibold text-zinc-900 mb-2">Access Restricted</h2>
          <p className="text-zinc-500 mb-6">{errorMsg}</p>
          <button 
            onClick={() => window.location.reload()}
            className="w-full py-3 bg-zinc-900 text-white rounded-xl font-medium hover:bg-zinc-800 transition-colors"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

const FileIcon = ({ type }: { type: string }) => {
  if (type.startsWith('image/')) return <ImageIcon className="w-5 h-5 text-indigo-500" />;
  if (type.startsWith('audio/')) return <Music className="w-5 h-5 text-emerald-500" />;
  if (type.startsWith('video/')) return <Video className="w-5 h-5 text-rose-500" />;
  if (type.includes('pdf')) return <FileText className="w-5 h-5 text-red-500" />;
  return <File className="w-5 h-5 text-blue-500" />;
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Connection Test
  useEffect(() => {
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error) {
          if (error.message.includes('the client is offline')) {
            console.error("Firestore is offline. Please check your internet connection or Firebase configuration.");
          } else if (error.message.includes('permission-denied')) {
            console.warn("Connection test permission denied - this is normal if rules are strict.");
          }
        }
      }
    };
    testConnection();
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user) {
      setFiles([]);
      return;
    }

    const q = query(
      collection(db, 'files'),
      where('ownerId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const newFiles = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as FileRecord[];
      setFiles(newFiles);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'files');
    });

    return unsubscribe;
  }, [user]);

  const handleFirestoreError = (error: any, operationType: OperationType, path: string | null) => {
    const errInfo: FirestoreErrorInfo = {
      error: error instanceof Error ? error.message : String(error),
      authInfo: {
        userId: auth.currentUser?.uid,
        email: auth.currentUser?.email,
      },
      operationType,
      path
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  };

  const handleGooglePhotosConnect = async () => {
    try {
      setIsSyncing(true);
      const result = await signInWithGooglePhotos();
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken;

      if (!token) throw new Error('Failed to get access token');

      // Fetch latest photos from Google Photos
      const response = await fetch('https://photoslibrary.googleapis.com/v1/mediaItems?pageSize=5', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!response.ok) throw new Error('Failed to fetch photos');
      
      const data = await response.json();
      const items = data.mediaItems || [];

      for (const item of items) {
        // Check if file already exists (simple name check)
        if (files.some(f => f.name === item.filename)) continue;

        await addDoc(collection(db, 'files'), {
          name: item.filename,
          type: item.mimeType,
          size: 0,
          content: item.baseUrl,
          ownerId: user!.uid,
          createdAt: serverTimestamp(),
          isPublic: false,
          source: 'Google Photos'
        });
      }
      
      alert(`Successfully synced ${items.length} photos from Google Photos!`);
    } catch (error: any) {
      if (error.code === 'auth/popup-blocked') {
        alert('The login popup was blocked by your browser. Please allow popups for this site and try again.');
      } else {
        console.error('Google Photos Error:', error);
        alert('Failed to sync with Google Photos. Make sure you have the API enabled in your Google Cloud project.');
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (!user) return;
    
    setIsUploading(true);
    setUploadProgress(0);

    for (const file of acceptedFiles) {
      try {
        // Limit file size to 800KB for Firestore safety (1MB limit)
        if (file.size > 800 * 1024) {
          alert(`File ${file.name} is too large. Max size is 800KB.`);
          continue;
        }

        const reader = new FileReader();
        const contentPromise = new Promise<string>((resolve) => {
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(file);
        });

        const content = await contentPromise;

        await addDoc(collection(db, 'files'), {
          name: file.name,
          type: file.type,
          size: file.size,
          content,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          isPublic: false
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, 'files');
      }
    }
    
    setIsUploading(false);
  }, [user]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop
  } as any);

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this file?')) return;
    try {
      await deleteDoc(doc(db, 'files', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `files/${id}`);
    }
  };

  const handleDownload = (file: FileRecord) => {
    const link = document.createElement('a');
    link.href = file.content;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCompress = async (file: FileRecord) => {
    try {
      if (!user) return;
      
      // Get the data from the content URL
      const response = await fetch(file.content);
      const blob = await response.blob();
      const arrayBuffer = await blob.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      // Compress using fflate (lossless GZIP)
      const compressed = fflate.gzipSync(uint8Array);
      
      // Convert back to base64 for storage
      const reader = new FileReader();
      const compressedBlob = new Blob([compressed], { type: 'application/gzip' });
      
      reader.onloadend = async () => {
        const base64data = reader.result as string;
        
        await addDoc(collection(db, 'files'), {
          name: `${file.name}.gz`,
          type: 'application/gzip',
          size: compressed.length,
          content: base64data,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          isPublic: false,
          source: 'CloudVault Compression'
        });
        
        alert(`File compressed successfully! Saved ${formatBytes(file.size - compressed.length)}`);
      };
      
      reader.readAsDataURL(compressedBlob);
    } catch (error) {
      console.error('Compression error:', error);
      alert('Failed to compress file.');
    }
  };

  const [activeTab, setActiveTab] = useState<'files' | 'connections' | 'vault'>('files');
  const [activeCategory, setActiveCategory] = useState<'all' | 'photos' | 'documents' | 'audio' | 'video' | 'others'>('all');
  const [isOthersDropdownOpen, setIsOthersDropdownOpen] = useState(false);
  const othersDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (othersDropdownRef.current && !othersDropdownRef.current.contains(event.target as Node)) {
        setIsOthersDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isVaultUnlocked, setIsVaultUnlocked] = useState(false);
  const [vaultPIN, setVaultPIN] = useState('');
  const [savedPIN, setSavedPIN] = useState<string | null>(null);
  const [pinError, setPinError] = useState('');
  useEffect(() => {
    if (!user) return;
    const unsubscribe = onSnapshot(doc(db, 'userConfigs', user.uid), (snapshot) => {
      if (snapshot.exists()) {
        const config = snapshot.data();
        setSavedPIN(config.vaultPasscode || null);
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `userConfigs/${user.uid}`);
    });
    return unsubscribe;
  }, [user]);

  const handleToggleHide = async (file: FileRecord) => {
    try {
      await updateDoc(doc(db, 'files', file.id), {
        isHidden: !file.isHidden
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `files/${file.id}`);
    }
  };

  const handleLogin = async () => {
    try {
      await signInWithGoogle();
    } catch (error: any) {
      if (error.code === 'auth/popup-blocked') {
        alert('The login popup was blocked by your browser. Please allow popups for this site and try again.');
      } else {
        console.error('Login Error:', error);
      }
    }
  };

  const handleUnlockVault = () => {
    if (vaultPIN === savedPIN) {
      setIsVaultUnlocked(true);
      setPinError('');
    } else {
      setPinError('Incorrect PIN. Please try again.');
      setVaultPIN('');
    }
  };

  const handleSetPIN = async () => {
    if (!user || vaultPIN.length < 4) {
      setPinError('PIN must be at least 4 digits.');
      return;
    }
    try {
      const q = query(collection(db, 'userConfigs'), where('uid', '==', user.uid));
      // We'll use a specific doc ID for user config to make it easier, 
      // but let's just find the existing one or create new.
      // For simplicity, let's use the user's UID as the doc ID for userConfigs.
      await setDoc(doc(db, 'userConfigs', user.uid), {
        uid: user.uid,
        vaultPasscode: vaultPIN
      });
      setSavedPIN(vaultPIN);
      setIsVaultUnlocked(true);
      setVaultPIN('');
      setPinError('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'userConfigs');
    }
  };
  const getCategory = (type: string) => {
    if (type.startsWith('image/')) return 'photos';
    if (type.startsWith('audio/')) return 'audio';
    if (type.startsWith('video/')) return 'video';
    if (type.includes('pdf') || type.includes('word') || type.includes('text') || type.includes('document') || type.includes('sheet') || type.includes('presentation')) return 'documents';
    return 'others';
  };

  const filteredFiles = files.filter(f => {
    const matchesSearch = f.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = activeCategory === 'all' || getCategory(f.type) === activeCategory;
    
    if (activeTab === 'vault') {
      return matchesSearch && matchesCategory && f.isHidden;
    }
    
    return matchesSearch && matchesCategory && !f.isHidden;
  });

  const [authView, setAuthView] = useState<'landing' | 'signin' | 'signup'>('landing');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 relative overflow-hidden">
        <div className="absolute top-[20%] left-[20%] w-[40%] h-[40%] bg-indigo-500/10 blur-[100px] rounded-full animate-pulse" />
        <div className="absolute bottom-[20%] right-[20%] w-[40%] h-[40%] bg-rose-500/10 blur-[100px] rounded-full" />
        
        <div className="animate-pulse flex flex-col items-center relative z-10">
          <Cloud className="w-12 h-12 text-indigo-600 mb-4" />
          <div className="h-2 w-32 bg-indigo-200 rounded-full" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 relative overflow-hidden">
        {/* Decorative background elements */}
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-indigo-500/10 blur-[120px] rounded-full animate-pulse" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-rose-500/10 blur-[120px] rounded-full" />
        <div className="absolute top-[20%] right-[10%] w-[30%] h-[30%] bg-amber-500/10 blur-[100px] rounded-full" />
        
        <img 
          src="https://images.unsplash.com/photo-1557683316-973673baf926?auto=format&fit=crop&q=80&w=1000" 
          className="absolute inset-0 w-full h-full object-cover opacity-[0.05] mix-blend-overlay pointer-events-none"
          alt=""
          referrerPolicy="no-referrer"
        />
        
        <AnimatePresence mode="wait">
          {authView === 'landing' && (
            <motion.div 
              key="landing"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="max-w-md w-full bg-white/80 backdrop-blur-xl rounded-3xl shadow-2xl shadow-indigo-100 border border-white p-10 text-center relative z-10"
            >
              <div className="w-20 h-20 bg-gradient-to-br from-indigo-600 to-violet-600 rounded-2xl flex items-center justify-center mx-auto mb-8 rotate-3 shadow-xl">
                <Cloud className="w-10 h-10 text-white" />
              </div>
              <h1 className="text-4xl font-black text-slate-900 mb-3 tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-violet-600">
                CloudVault
              </h1>
              <p className="text-slate-500 mb-10 text-lg leading-relaxed">
                Secure, lightweight storage for your digital life. Access your files anywhere, anytime.
              </p>
              
              <div className="space-y-4">
                <button 
                  onClick={() => setAuthView('signup')}
                  className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-semibold hover:bg-indigo-700 transition-all active:scale-[0.98] shadow-lg shadow-indigo-200"
                >
                  Create Account
                </button>
                <button 
                  onClick={() => setAuthView('signin')}
                  className="w-full py-4 bg-white text-indigo-600 border border-indigo-100 rounded-2xl font-semibold hover:bg-indigo-50 transition-all active:scale-[0.98]"
                >
                  Sign In
                </button>
              </div>

              <div className="mt-8 pt-8 border-t border-slate-100 flex items-center justify-center gap-6 opacity-60">
                <Shield className="w-5 h-5 text-indigo-500" />
                <Clock className="w-5 h-5 text-violet-500" />
                <HardDrive className="w-5 h-5 text-blue-500" />
              </div>
            </motion.div>
          )}

          {(authView === 'signin' || authView === 'signup') && (
            <motion.div 
              key="auth-form"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-md w-full bg-white/80 backdrop-blur-xl rounded-3xl shadow-2xl shadow-indigo-100 border border-white p-10 relative z-10"
            >
              <button 
                onClick={() => setAuthView('landing')}
                className="mb-8 text-sm font-medium text-slate-500 hover:text-indigo-600 flex items-center gap-2 transition-colors"
              >
                ← Back
              </button>
              
              <h2 className="text-2xl font-bold text-slate-900 mb-2">
                {authView === 'signin' ? 'Welcome Back' : 'Get Started'}
              </h2>
              <p className="text-slate-500 mb-8">
                {authView === 'signin' 
                  ? 'Sign in to access your secure vault.' 
                  : 'Join CloudVault and start securing your files today.'}
              </p>

              <button 
                onClick={handleLogin}
                className="w-full py-4 bg-white text-slate-900 border border-slate-200 rounded-2xl font-semibold hover:bg-slate-50 transition-all active:scale-[0.98] flex items-center justify-center gap-3 shadow-sm"
              >
                <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="Google" />
                Continue with Google
              </button>

              <p className="mt-8 text-center text-sm text-slate-400">
                {authView === 'signin' ? "Don't have an account?" : "Already have an account?"}{' '}
                <button 
                  onClick={() => setAuthView(authView === 'signin' ? 'signup' : 'signin')}
                  className="text-indigo-600 font-semibold hover:underline"
                >
                  {authView === 'signin' ? 'Sign up' : 'Sign in'}
                </button>
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-indigo-600 selection:text-white relative overflow-hidden">
        {/* Colorful Background Elements */}
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-[10%] -left-[10%] w-[40%] h-[40%] rounded-full bg-indigo-500/10 blur-[120px] animate-pulse" />
          <div className="absolute top-[20%] -right-[5%] w-[30%] h-[30%] rounded-full bg-rose-500/10 blur-[100px]" />
          <div className="absolute -bottom-[10%] left-[20%] w-[50%] h-[50%] rounded-full bg-violet-500/10 blur-[150px]" />
          
          {/* Vibrant Background Images */}
          <img 
            src="https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&q=80&w=1000" 
            className="absolute top-0 left-0 w-full h-full object-cover opacity-[0.03] mix-blend-overlay"
            alt=""
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-white/40 via-transparent to-white/40 backdrop-blur-[2px]" />
        </div>

        <div className="relative z-10">
          {/* Header */}
        <header className="sticky top-0 z-30 bg-white/70 backdrop-blur-md border-b border-slate-200 px-6 py-4">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-8">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-gradient-to-br from-indigo-600 to-violet-600 rounded-lg shadow-md shadow-indigo-200">
                  <Cloud className="w-5 h-5 text-white" />
                </div>
                <span className="text-xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-violet-600">CloudVault</span>
              </div>

              <nav className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <button 
                  onClick={() => setActiveTab('files')}
                  className={cn(
                    "px-4 py-1.5 rounded-lg text-sm font-medium transition-all",
                    activeTab === 'files' ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-900"
                  )}
                >
                  My Vault
                </button>
                <button 
                  onClick={() => setActiveTab('connections')}
                  className={cn(
                    "px-4 py-1.5 rounded-lg text-sm font-medium transition-all",
                    activeTab === 'connections' ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-900"
                  )}
                >
                  Connections
                </button>
                <button 
                  onClick={() => setActiveTab('vault')}
                  className={cn(
                    "px-4 py-1.5 rounded-lg text-sm font-medium transition-all flex items-center gap-2",
                    activeTab === 'vault' ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-900"
                  )}
                >
                  <Lock className="w-3.5 h-3.5" />
                  Hidden Vault
                </button>
              </nav>
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-indigo-50 rounded-full text-xs font-medium text-indigo-600">
                <div className="w-2 h-2 bg-indigo-500 rounded-full animate-pulse" />
                {files.length} Files Stored
              </div>
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-emerald-50 rounded-full text-xs font-medium text-emerald-600">
                <Sparkles className="w-3 h-3" />
                AI Agent Active
              </div>
              <div className="h-8 w-[1px] bg-slate-200 mx-2 hidden md:block" />
              <div className="flex items-center gap-3">
                <img 
                  src={user.photoURL || `https://ui-avatars.com/api/?name=${user.displayName}`} 
                  className="w-8 h-8 rounded-full border-2 border-indigo-100"
                  alt={user.displayName || 'User'}
                />
                <div className="flex items-center gap-1">
                  <button 
                    onClick={switchAccount}
                    className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                    title="Switch Account"
                  >
                    <Users className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={logout}
                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    title="Sign Out"
                  >
                    <LogOut className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-6 py-8">
          {activeTab === 'files' && (
            <>
              {/* Actions Bar */}
              <div className="flex flex-col md:flex-row gap-4 mb-6">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                type="text"
                placeholder="Search files..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-12 pr-4 py-3 bg-white border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all"
              />
            </div>
            <label className="flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 text-white rounded-2xl font-medium hover:bg-indigo-700 transition-all cursor-pointer shadow-lg shadow-indigo-100 active:scale-[0.98]">
              <Plus className="w-5 h-5" />
              Upload File
              <input 
                type="file" 
                multiple 
                className="hidden" 
                onChange={(e) => {
                  if (e.target.files) onDrop(Array.from(e.target.files));
                }}
              />
            </label>
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-2 mb-8">
            <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar flex-1">
              {[
                { id: 'all', label: 'All Files', icon: Cloud },
                { id: 'photos', label: 'Photos', icon: ImageIcon },
                { id: 'video', label: 'Videos', icon: Video },
                { id: 'audio', label: 'Audio', icon: Music },
                { id: 'documents', label: 'Documents', icon: FileText },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveCategory(tab.id as any)}
                  className={cn(
                    "flex items-center gap-2 px-5 py-2.5 rounded-xl font-medium transition-all whitespace-nowrap",
                    activeCategory === tab.id 
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-100" 
                      : "bg-white text-slate-500 hover:text-slate-900 border border-slate-200"
                  )}
                >
                  <tab.icon className="w-4 h-4" />
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Others Block with Arrow and Dropdown */}
            <div className="relative" ref={othersDropdownRef}>
              <button
                onClick={() => {
                  setActiveCategory('others');
                  setIsOthersDropdownOpen(!isOthersDropdownOpen);
                }}
                className={cn(
                  "flex items-center gap-2 px-5 py-2.5 rounded-xl font-medium transition-all whitespace-nowrap",
                  activeCategory === 'others' 
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-100" 
                    : "bg-white text-slate-500 hover:text-slate-900 border border-slate-200"
                )}
              >
                <MoreVertical className="w-4 h-4" />
                Others
                <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", isOthersDropdownOpen && "rotate-180")} />
              </button>

              <AnimatePresence>
                {isOthersDropdownOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                    className="absolute top-full right-0 mt-2 w-64 bg-white rounded-2xl shadow-2xl border border-slate-100 p-2 z-[100]"
                  >
                    <div className="space-y-1">
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <PlusSquare className="w-4 h-4 text-indigo-500" />
                        New Block
                      </button>
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <Star className="w-4 h-4 text-amber-500" />
                        Favourite
                      </button>
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <Trash className="w-4 h-4 text-rose-500" />
                        Recycle Bin
                      </button>
                      
                      <div className="h-[1px] bg-slate-100 my-1" />
                      <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">System</div>
                      
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <Database className="w-4 h-4 text-emerald-500" />
                        Storage Usage
                      </button>
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <Settings className="w-4 h-4 text-slate-500" />
                        App Settings
                      </button>
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <HelpCircle className="w-4 h-4 text-indigo-400" />
                        Help & Feedback
                      </button>

                      <div className="h-[1px] bg-slate-100 my-1" />
                      <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Appearance</div>
                      
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <Type className="w-4 h-4 text-slate-400" />
                        Font Size
                      </button>
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <Palette className="w-4 h-4 text-slate-400" />
                        Design
                      </button>
                      <button className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg transition-colors">
                        <Layout className="w-4 h-4 text-slate-400" />
                        Background
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Dropzone */}
          <div 
            {...getRootProps()} 
            className={cn(
              "relative mb-12 p-12 border-2 border-dashed rounded-3xl transition-all flex flex-col items-center justify-center text-center",
              isDragActive ? "border-indigo-600 bg-indigo-50/50" : "border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/10"
            )}
          >
            <input {...getInputProps()} />
            <div className="w-16 h-16 bg-indigo-50 rounded-2xl flex items-center justify-center mb-4">
              <Upload className={cn("w-8 h-8 transition-transform", isDragActive ? "scale-110 text-indigo-600" : "text-indigo-400")} />
            </div>
            <h3 className="text-lg font-semibold mb-1">Drag and drop files here</h3>
            <p className="text-slate-500 text-sm">Support for images, PDFs, and documents up to 800KB</p>
            
            {isUploading && (
              <div className="absolute inset-0 bg-white/80 backdrop-blur-sm rounded-3xl flex flex-col items-center justify-center z-10">
                <div className="w-48 h-1.5 bg-slate-100 rounded-full overflow-hidden mb-4">
                  <motion.div 
                    className="h-full bg-indigo-600"
                    initial={{ width: 0 }}
                    animate={{ width: '100%' }}
                    transition={{ duration: 2, repeat: Infinity }}
                  />
                </div>
                <p className="text-sm font-medium text-indigo-600">Uploading your files...</p>
              </div>
            )}
          </div>

          {/* File Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            <AnimatePresence mode="popLayout">
              {filteredFiles.map((file) => (
                <motion.div
                  key={file.id}
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="group bg-white border border-slate-200 rounded-2xl p-4 hover:shadow-2xl hover:shadow-indigo-100/50 transition-all hover:-translate-y-1"
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="p-3 bg-slate-50 rounded-xl group-hover:bg-indigo-50 transition-colors">
                      <FileIcon type={file.type} />
                    </div>
                    <div className="flex items-center gap-1">
                      <button 
                        onClick={() => handleDownload(file)}
                        className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                        title="Download"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={() => handleCompress(file)}
                        className="p-2 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-all"
                        title="Compress (Lossless)"
                      >
                        <Zap className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={() => handleToggleHide(file)}
                        className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                        title={file.isHidden ? "Show in Vault" : "Hide in Vault"}
                      >
                        {file.isHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                      <button 
                        onClick={() => handleDelete(file.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  
                  <div className="mb-4">
                    <h4 className="font-semibold text-slate-900 truncate mb-1" title={file.name}>
                      {file.name}
                    </h4>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="px-1.5 py-0.5 bg-slate-100 rounded text-slate-600 font-medium">{formatBytes(file.size)}</span>
                      <span>•</span>
                      <span>{file.createdAt?.seconds ? format(file.createdAt.seconds * 1000, 'MMM d, yyyy') : 'Just now'}</span>
                    </div>
                  </div>

                  {file.type.startsWith('image/') && (
                    <div className="aspect-video rounded-xl overflow-hidden bg-slate-100 border border-slate-100">
                      <img 
                        src={file.content} 
                        alt={file.name} 
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  )}

                  {file.type.startsWith('video/') && (
                    <div className="aspect-video rounded-xl overflow-hidden bg-slate-900 border border-slate-800 relative group/video">
                      <video 
                        src={file.content} 
                        className="w-full h-full object-cover"
                        controls={false}
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover/video:bg-black/40 transition-all">
                        <div className="w-10 h-10 bg-white/20 backdrop-blur-md rounded-full flex items-center justify-center border border-white/30">
                          <Play className="w-5 h-5 text-white fill-white" />
                        </div>
                      </div>
                    </div>
                  )}

                  {file.type.startsWith('audio/') && (
                    <div className="rounded-xl overflow-hidden bg-emerald-50 border border-emerald-100 p-4 flex items-center gap-3">
                      <div className="w-10 h-10 bg-emerald-500 rounded-lg flex items-center justify-center shadow-sm">
                        <Music className="w-5 h-5 text-white" />
                      </div>
                      <div className="flex-1">
                        <div className="h-1 bg-emerald-200 rounded-full overflow-hidden">
                          <div className="h-full w-1/3 bg-emerald-500" />
                        </div>
                      </div>
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>

            {filteredFiles.length === 0 && !isUploading && (
              <div className="col-span-full py-20 flex flex-col items-center justify-center text-center">
                <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mb-6">
                  <Search className="w-10 h-10 text-slate-300" />
                </div>
                <h3 className="text-xl font-semibold text-slate-900 mb-2">No files found</h3>
                <p className="text-slate-500 max-w-xs mx-auto">
                  {searchQuery ? `We couldn't find any files matching "${searchQuery}"` : "Start uploading your photos and documents to keep them safe."}
                </p>
              </div>
            )}
          </div>
            </>
          )}

          {activeTab === 'connections' && (
            <div className="max-w-4xl mx-auto">
              <div className="mb-10">
                <h2 className="text-3xl font-bold text-slate-900 mb-2">Integrations</h2>
                <p className="text-slate-500">Connect your favorite services to automatically sync and store your photos.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Google Photos */}
                <div className="bg-white border border-slate-200 rounded-3xl p-8 hover:shadow-xl hover:shadow-indigo-100/50 transition-all">
                  <div className="flex items-center gap-4 mb-6">
                    <div className="w-14 h-14 bg-slate-50 rounded-2xl flex items-center justify-center">
                      <img src="https://www.google.com/favicon.ico" className="w-8 h-8" alt="Google Photos" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold text-slate-900">Google Photos</h3>
                      <p className="text-sm text-slate-500">Import your latest photos automatically</p>
                    </div>
                  </div>
                  <p className="text-slate-600 mb-8 text-sm leading-relaxed">
                    Connect your Google account to browse and import your photos directly into CloudVault. We'll keep them safe and organized.
                  </p>
                  <button 
                    onClick={handleGooglePhotosConnect}
                    disabled={isSyncing}
                    className={cn(
                      "w-full py-3 rounded-xl font-semibold transition-all flex items-center justify-center gap-2",
                      isSyncing 
                        ? "bg-slate-100 text-slate-400 cursor-not-allowed" 
                        : "bg-indigo-600 text-white hover:bg-indigo-700 shadow-lg shadow-indigo-100"
                    )}
                  >
                    {isSyncing ? (
                      <>
                        <div className="w-4 h-4 border-2 border-slate-300 border-t-indigo-600 rounded-full animate-spin" />
                        Syncing...
                      </>
                    ) : (
                      <>
                        <Cloud className="w-5 h-5" />
                        Connect & Sync Photos
                      </>
                    )}
                  </button>
                </div>

                {/* Dropbox Placeholder */}
                <div className="bg-white border border-slate-200 rounded-3xl p-8 opacity-60 grayscale hover:grayscale-0 hover:opacity-100 transition-all">
                  <div className="flex items-center gap-4 mb-6">
                    <div className="w-14 h-14 bg-slate-50 rounded-2xl flex items-center justify-center">
                      <HardDrive className="w-8 h-8 text-blue-600" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold text-slate-900">Dropbox</h3>
                      <p className="text-sm text-slate-500">Coming Soon</p>
                    </div>
                  </div>
                  <p className="text-slate-600 mb-8 text-sm leading-relaxed">
                    Sync your Dropbox folders directly. This integration is currently in development and will be available soon.
                  </p>
                  <button 
                    disabled
                    className="w-full py-3 bg-slate-100 text-slate-400 rounded-xl font-semibold cursor-not-allowed"
                  >
                    Coming Soon
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'vault' && (
            <div className="max-w-4xl mx-auto">
              <div className="mb-10">
                <h2 className="text-3xl font-bold text-slate-900 mb-2">Hidden Vault</h2>
                <p className="text-slate-500">Secure your most sensitive files with an extra layer of protection.</p>
              </div>

              {!isVaultUnlocked ? (
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white/80 backdrop-blur-xl border border-white rounded-[2.5rem] p-12 text-center shadow-2xl shadow-indigo-100/20 relative overflow-hidden"
                >
                  <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-indigo-500 via-violet-500 to-rose-500" />
                  
                  <div className="w-24 h-24 bg-gradient-to-br from-indigo-50 to-violet-50 rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-inner">
                    <Lock className="w-12 h-12 text-indigo-600" />
                  </div>
                  
                  <h3 className="text-3xl font-black text-slate-900 mb-4 tracking-tight">
                    {savedPIN ? 'Vault Locked' : 'Set Up Your Vault'}
                  </h3>
                  <p className="text-slate-500 mb-10 max-w-sm mx-auto leading-relaxed">
                    {savedPIN 
                      ? 'Enter your secure 4-digit PIN to access your hidden files.' 
                      : 'Create a secure PIN to start hiding sensitive documents from your main vault.'}
                  </p>

                  <div className="max-w-xs mx-auto">
                    <div className="flex justify-center gap-4 mb-10">
                      {[0, 1, 2, 3].map((i) => (
                        <motion.div 
                          key={i}
                          animate={{ 
                            scale: vaultPIN.length > i ? 1.2 : 1,
                            backgroundColor: vaultPIN.length > i ? '#4f46e5' : '#f1f5f9'
                          }}
                          className={cn(
                            "w-5 h-5 rounded-full border-2 transition-all",
                            vaultPIN.length > i ? "border-indigo-600" : "border-slate-200"
                          )}
                        />
                      ))}
                    </div>
                    
                    <div className="grid grid-cols-3 gap-4 mb-8">
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, 'OK'].map((num) => (
                        <button
                          key={num}
                          onClick={() => {
                            if (num === 'C') setVaultPIN('');
                            else if (num === 'OK') savedPIN ? handleUnlockVault() : handleSetPIN();
                            else if (vaultPIN.length < 4) {
                              const next = vaultPIN + num;
                              setVaultPIN(next);
                              if (next.length === 4 && savedPIN) {
                                // Auto-unlock if PIN is 4 digits and we have a saved PIN
                                if (next === savedPIN) {
                                  setIsVaultUnlocked(true);
                                  setPinError('');
                                  setVaultPIN('');
                                }
                              }
                            }
                          }}
                          className={cn(
                            "h-16 rounded-2xl font-bold text-xl transition-all active:scale-90 flex items-center justify-center",
                            num === 'OK' 
                              ? "bg-indigo-600 text-white hover:bg-indigo-700 shadow-lg shadow-indigo-200" 
                              : "bg-slate-50 text-slate-900 hover:bg-indigo-50 hover:text-indigo-600"
                          )}
                        >
                          {num}
                        </button>
                      ))}
                    </div>

                    {pinError && (
                      <motion.p 
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="text-rose-500 text-sm font-semibold mb-4"
                      >
                        {pinError}
                      </motion.p>
                    )}
                  </div>
                </motion.div>
              ) : (
                <div className="space-y-8">
                  <div className="flex items-center justify-between bg-white/50 backdrop-blur-sm p-4 rounded-2xl border border-white shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-emerald-100 rounded-xl">
                        <Unlock className="w-5 h-5 text-emerald-600" />
                      </div>
                      <div>
                        <span className="font-bold text-slate-900 block">Vault Unlocked</span>
                        <span className="text-xs text-slate-500">Your hidden files are now visible</span>
                      </div>
                    </div>
                    <button 
                      onClick={() => {
                        setIsVaultUnlocked(false);
                        setVaultPIN('');
                      }}
                      className="px-4 py-2 bg-slate-900 text-white rounded-xl text-sm font-semibold hover:bg-slate-800 transition-all active:scale-95"
                    >
                      Lock Vault
                    </button>
                  </div>

                  {/* Hidden Files Grid */}
                  {filteredFiles.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      <AnimatePresence mode="popLayout">
                        {filteredFiles.map((file) => (
                          <motion.div
                            key={file.id}
                            layout
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.9 }}
                            className="group bg-white border border-slate-200 rounded-3xl p-5 hover:shadow-2xl hover:shadow-indigo-100/50 transition-all hover:-translate-y-1"
                          >
                            <div className="flex items-start justify-between mb-4">
                              <div className="p-3 bg-slate-50 rounded-2xl group-hover:bg-indigo-50 transition-colors">
                                <FileIcon type={file.type} />
                              </div>
                              <div className="flex items-center gap-1">
                                <button 
                                  onClick={() => handleToggleHide(file)}
                                  className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all"
                                  title="Move to Main Vault"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                                <button 
                                  onClick={() => handleDelete(file.id)}
                                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                                  title="Delete Permanently"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            
                            <div className="mb-4">
                              <h4 className="font-bold text-slate-900 truncate mb-1">{file.name}</h4>
                              <div className="flex items-center gap-2 text-[10px] text-slate-400 uppercase tracking-wider font-bold">
                                <span>{formatBytes(file.size)}</span>
                                <span>•</span>
                                <span>{file.createdAt?.seconds ? format(file.createdAt.seconds * 1000, 'MMM d') : 'Just now'}</span>
                              </div>
                            </div>

                            {file.type.startsWith('image/') && (
                              <div className="aspect-video rounded-2xl overflow-hidden bg-slate-100 border border-slate-50">
                                <img 
                                  src={file.content} 
                                  alt={file.name} 
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                            )}
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </div>
                  ) : (
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="text-center py-24 bg-white/40 backdrop-blur-sm border-2 border-slate-200 rounded-[2.5rem] border-dashed"
                    >
                      <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-6">
                        <EyeOff className="w-10 h-10 text-slate-300" />
                      </div>
                      <h3 className="text-xl font-bold text-slate-900 mb-2">Your vault is empty</h3>
                      <p className="text-slate-500 max-w-xs mx-auto">
                        Files you hide from your main vault will appear here, protected by your PIN.
                      </p>
                    </motion.div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>

        {/* Footer */}
        <footer className="max-w-7xl mx-auto px-6 py-12 border-t border-slate-200 mt-12">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6 text-sm text-slate-500">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-500" />
              End-to-end secure storage
            </div>
            <div className="flex items-center gap-6">
              <a href="#" className="hover:text-indigo-600 transition-colors">Privacy</a>
              <a href="#" className="hover:text-indigo-600 transition-colors">Terms</a>
              <a href="#" className="hover:text-indigo-600 transition-colors">Support</a>
            </div>
            <p>© 2026 CloudVault. All rights reserved.</p>
          </div>
        </footer>
        <AIAssistant userFiles={files} userName={user?.displayName || null} />
      </div>
    </div>
  </ErrorBoundary>
  );
}
