
import React, { useState, useEffect, useRef } from 'react';
// Fix: Use import * as and cast to any to bypass named export errors
import * as ReactRouterDOM from 'react-router-dom';
const { useParams, useNavigate } = ReactRouterDOM as any;
import { db } from '../services/db';
import { Animal, Especie, Porte, Sexo, AnimalCondicao, Tutor, Solicitante } from '../types';
import { syncAnimalToSupabase, syncTutorToSupabase, syncSolicitanteToSupabase } from '../src/lib/supabaseSync';
import { fetchAnimalById, fetchAnimalOriginDocumentMeta, fetchAnimalOriginDocumentContent, saveAnimalOriginDocument, deleteAnimalOriginDocument } from '../src/lib/supabaseQueries';
import { supabase } from '../src/lib/supabase';
import { uploadAnimalPhoto, compressImage } from '../src/lib/storageService';
import { validateCPF, formatCPF, formatTelefone } from '../utils/validation';
import { ArrowLeft, Save, AlertCircle, CheckCircle2, Stethoscope, AlertTriangle, Skull, MapPin, Calendar, Palette, UserCheck, Camera, Upload, X, Building2, User, Ambulance, UserCircle, HeartPulse, ClipboardList, Home, FileText, CheckCircle, Cpu, QrCode, HelpCircle, Shield, TreePine, Flame, Clock, Loader2, Eye, Download, RefreshCw, FileCheck } from 'lucide-react';

const AnimalForm: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cadUnicoRef = useRef<HTMLInputElement>(null);
  const originDocRef = useRef<HTMLInputElement>(null);
  const user = db.getCurrentUser();
  const isVetOrAdmin = user?.role === 'VETERINARIO' || user?.role === 'ADMIN';

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error' | 'info', text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'RESGATE' | 'EXTERNO'>('RESGATE');
  const [solicitanteType, setSolicitanteType] = useState<'PARTICULAR' | 'ONG' | 'BOMBEIROS' | 'PM' | 'AMBIENTAL' | 'DESCONHECIDO'>('PARTICULAR');
  const [ongs, setOngs] = useState<Solicitante[]>([]);

  // Estado para Encaminhamento por Clínica Veterinária Conveniada
  const [isClinicaConveniada, setIsClinicaConveniada] = useState<boolean>(false);
  const [nomeClinica, setNomeClinica] = useState<string>('');
  const [originDoc, setOriginDoc] = useState<{
    nomeArquivo: string;
    tipoMime: string;
    tamanhoBytes: number;
    arquivo: string;
  } | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState<boolean>(false);
  
  const [animal, setAnimal] = useState<any>({
    nome: '',
    peso: '',
    idade: '',
    corPelagem: '',
    especie: Especie.CAO,
    raca: '',
    porte: Porte.MEDIO,
    sexo: Sexo.MACHO,
    castrado: false,
    microchipado: false,
    numeroMicrochip: '',
    temTutor: false,
    condicao: AnimalCondicao.ACOLHIDO,
    localResgate: '',
    dataResgate: new Date().toISOString().split('T')[0],
    motivo: '',
    foto: '',
    resgateSamuvet: false,
    responsavelSamuvet: '',
    dataObito: '',
    causaObito: '',
    dataSoltura: '',
    localSoltura: ''
  });

  const [solicitante, setSolicitante] = useState<any>({
    id: '',
    nomeCompleto: '',
    cpf: '',
    telefone: '',
    tipo: 'CIDADAO',
    codigoOng: '',
    responsavel: '',
    endereco: '',
  });

  const [tutor, setTutor] = useState<any>({
    id: '',
    nomeCompleto: '',
    cpf: '',
    telefone: '',
    endereco: '',
    temCadUnico: false,
    documentoCadUnico: ''
  });

  const [loadingInitial, setLoadingInitial] = useState(false);
  const loadedTutorCpfRef = useRef<string>('');
  const loadedSolCpfRef = useRef<string>('');
  const condicaoExplicitlyChangedRef = useRef<boolean>(false);
  const initialRemoteCondicaoRef = useRef<AnimalCondicao | null>(null);

  useEffect(() => {
    setOngs(db.getOngs());
  }, []);

  const applyAnimalData = (data: any) => {
    const rawResgate = data.dataResgate ? String(data.dataResgate).split('T')[0] : '';
    const rawObito = data.dataObito ? String(data.dataObito).split('T')[0] : '';
    const rawSoltura = data.dataSoltura ? String(data.dataSoltura).split('T')[0] : '';

    setAnimal({
      ...data,
      id: data.id,
      nome: data.nome || '',
      peso: data.peso !== undefined && data.peso !== null ? data.peso.toString() : '',
      idade: data.idade || '',
      corPelagem: data.corPelagem || '',
      especie: data.especie || Especie.CAO,
      raca: data.raca || 'SRD',
      porte: data.porte || Porte.MEDIO,
      sexo: data.sexo || Sexo.MACHO,
      condicao: data.condicao || AnimalCondicao.ACOLHIDO,
      localResgate: data.localResgate || '',
      dataResgate: rawResgate || new Date().toISOString().split('T')[0],
      motivo: data.motivo || '',
      dataObito: rawObito,
      causaObito: data.causaObito || '',
      dataSoltura: rawSoltura,
      localSoltura: data.localSoltura || '',
      foto: data.foto || '',
      resgateSamuvet: !!data.resgateSamuvet,
      responsavelSamuvet: data.responsavelSamuvet || '',
      temTutor: !!data.temTutor,
      tutorId: data.tutorId || (data.tutor ? data.tutor.id : undefined),
      solicitanteId: data.solicitanteId || (data.solicitante ? data.solicitante.id : undefined),
      castrado: !!data.castrado,
      microchipado: !!data.microchipado,
      numeroMicrochip: data.numeroMicrochip || '',
      necessitaInternacao: !!data.necessitaInternacao,
      tipoAcomodacaoSugerida: data.tipoAcomodacaoSugerida || '',
      justificativaInternacao: data.justificativaInternacao || '',
      dataInternacao: data.dataInternacao || ''
    });

    const isExterno = !!data.temTutor;
    setActiveTab(isExterno ? 'EXTERNO' : 'RESGATE');

    if (data.tutor) {
      const formattedCpf = data.tutor.cpf ? formatCPF(data.tutor.cpf) : '';
      loadedTutorCpfRef.current = formattedCpf.replace(/\D/g, '');
      setTutor({
        id: data.tutor.id || data.tutorId || '',
        nomeCompleto: data.tutor.nomeCompleto || '',
        cpf: formattedCpf,
        telefone: data.tutor.telefone ? formatTelefone(data.tutor.telefone) : '',
        endereco: data.tutor.endereco || '',
        temCadUnico: !!data.tutor.temCadUnico,
        documentoCadUnico: data.tutor.documentoCadUnico || ''
      });
    }

    if (data.solicitante) {
      const formattedSolCpf = (data.solicitante.cpf && !data.solicitante.cpf.startsWith('INST-') && !data.solicitante.cpf.startsWith('DESC-'))
        ? formatCPF(data.solicitante.cpf)
        : (data.solicitante.cpf || '');
      loadedSolCpfRef.current = formattedSolCpf.replace(/\D/g, '');

      setSolicitante({
        id: data.solicitante.id || data.solicitanteId || '',
        nomeCompleto: data.solicitante.nomeCompleto || '',
        cpf: formattedSolCpf,
        telefone: data.solicitante.telefone ? formatTelefone(data.solicitante.telefone) : '',
        tipo: data.solicitante.tipo || (data.solicitante.codigoOng ? 'ONG' : 'CIDADAO'),
        codigoOng: data.solicitante.codigoOng || '',
        responsavel: data.solicitante.responsavel || '',
        endereco: data.solicitante.endereco || '',
        email: data.solicitante.email || ''
      });

      if (data.solicitante.cpf === 'INST-BOMBEIROS') setSolicitanteType('BOMBEIROS');
      else if (data.solicitante.cpf === 'INST-PM') setSolicitanteType('PM');
      else if (data.solicitante.cpf === 'INST-PA') setSolicitanteType('AMBIENTAL');
      else if (data.solicitante.tipo === 'DESCONHECIDO' || data.solicitante.cpf === 'DESC-ANONIMO' || data.solicitante.nomeCompleto?.toLowerCase().includes('desconhecido')) setSolicitanteType('DESCONHECIDO');
      else if (data.solicitante.tipo === 'ONG' || data.solicitante.codigoOng) setSolicitanteType('ONG');
      else setSolicitanteType('PARTICULAR');
    }
  };

  useEffect(() => {
    if (id) {
      condicaoExplicitlyChangedRef.current = false;
      initialRemoteCondicaoRef.current = null;

      // 1. Carrega imediatamente do cache local se disponível (render instantâneo)
      const local = db.getAnimalsJoined().find(a => a.id === id);
      if (local) {
        applyAnimalData(local);
      } else {
        setLoadingInitial(true);
      }

      // 2. Consulta SEMPRE no Supabase (Fonte Canônica Oficial) para garantir dados atualizados e completos em qualquer computador
      fetchAnimalById(id)
        .then(remoteAnimal => {
          if (remoteAnimal) {
            initialRemoteCondicaoRef.current = remoteAnimal.condicao;
            applyAnimalData(remoteAnimal);
          } else if (!local) {
            setMessage({ type: 'error', text: 'Registro do animal não foi localizado no banco de dados Supabase.' });
          }
        })
        .catch(err => {
          console.warn('Erro ao carregar animal do Supabase:', err);
          if (!local) {
            setMessage({ type: 'error', text: 'Falha ao buscar dados do animal no servidor.' });
          }
        })
        .finally(() => {
          setLoadingInitial(false);
        });

      // 3. Busca documento de origem vinculado (se houver)
      fetchAnimalOriginDocumentMeta(id).then(async doc => {
        if (doc) {
          setIsClinicaConveniada(true);
          setNomeClinica(doc.clinicaOrigem || '');
          const content = await fetchAnimalOriginDocumentContent(id);
          if (content) {
            setOriginDoc({
              nomeArquivo: doc.nomeArquivo,
              tipoMime: doc.tipoMime,
              tamanhoBytes: doc.tamanhoBytes || 0,
              arquivo: content,
            });
          }
        }
      }).catch(e => console.warn('Aviso ao consultar documento de origem:', e));
    }
  }, [id]);

  // Busca automática de Tutor por CPF (apenas quando o usuário DIGITA um CPF novo e diferente do carregado da edição)
  useEffect(() => {
    const cleanCPF = tutor.cpf ? tutor.cpf.replace(/\D/g, '') : '';
    if (cleanCPF.length === 11 && activeTab === 'EXTERNO') {
      if (id && cleanCPF === loadedTutorCpfRef.current) {
        return;
      }

      const formatted = formatCPF(cleanCPF);
      (async () => {
        try {
          const { data: remoteTut } = await supabase
            .from('tutores')
            .select('id, nome_completo, cpf, telefone, endereco, tem_cad_unico')
            .or(`cpf.eq.${formatted},cpf.eq.${cleanCPF}`)
            .maybeSingle();

          if (remoteTut) {
            loadedTutorCpfRef.current = cleanCPF;
            setTutor({
              id: remoteTut.id,
              nomeCompleto: remoteTut.nome_completo || '',
              cpf: formatCPF(remoteTut.cpf || cleanCPF),
              telefone: remoteTut.telefone ? formatTelefone(remoteTut.telefone) : '',
              endereco: remoteTut.endereco || '',
              temCadUnico: !!remoteTut.tem_cad_unico,
              documentoCadUnico: ''
            });
            setMessage({ type: 'info', text: 'Tutor localizado no banco de dados oficial (Supabase).' });
          } else {
            const existingTutor = db.getTutores().find(t => t.cpf === formatted || t.cpf?.replace(/\D/g, '') === cleanCPF);
            if (existingTutor) {
              loadedTutorCpfRef.current = cleanCPF;
              setTutor({
                id: existingTutor.id,
                nomeCompleto: existingTutor.nomeCompleto || '',
                cpf: formatCPF(existingTutor.cpf || cleanCPF),
                telefone: existingTutor.telefone ? formatTelefone(existingTutor.telefone) : '',
                endereco: existingTutor.endereco || '',
                temCadUnico: !!existingTutor.temCadUnico,
                documentoCadUnico: existingTutor.documentoCadUnico || ''
              });
              setMessage({ type: 'info', text: 'Tutor já cadastrado no sistema.' });
            }
          }
        } catch (err) {
          console.warn('Erro ao verificar CPF do tutor:', err);
        }
      })();
    }
  }, [tutor.cpf, activeTab, id]);

  // Busca automática de Solicitante por CPF (cache local + Supabase)
  useEffect(() => {
    const cleanCPF = solicitante.cpf ? solicitante.cpf.replace(/\D/g, '') : '';
    if (cleanCPF.length === 11 && activeTab === 'RESGATE' && solicitanteType === 'PARTICULAR') {
      if (id && cleanCPF === loadedSolCpfRef.current) {
        return;
      }

      const formatted = formatCPF(cleanCPF);
      (async () => {
        try {
          const { data: remoteSol } = await supabase
            .from('solicitantes')
            .select('id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email')
            .or(`cpf.eq.${formatted},cpf.eq.${cleanCPF}`)
            .maybeSingle();

          if (remoteSol) {
            loadedSolCpfRef.current = cleanCPF;
            setSolicitante({
              id: remoteSol.id,
              nomeCompleto: remoteSol.nome_completo || '',
              cpf: formatCPF(remoteSol.cpf || cleanCPF),
              telefone: remoteSol.telefone ? formatTelefone(remoteSol.telefone) : '',
              tipo: remoteSol.tipo || 'CIDADAO',
              codigoOng: remoteSol.codigo_ong || '',
              responsavel: remoteSol.responsavel || '',
              endereco: remoteSol.endereco || '',
              email: remoteSol.email || ''
            });
            setMessage({ type: 'info', text: 'Solicitante localizado no banco de dados oficial (Supabase).' });
          } else {
            const existingSolicitante = db.getSolicitantes().find(s => s.cpf === formatted || s.cpf?.replace(/\D/g, '') === cleanCPF);
            if (existingSolicitante) {
              loadedSolCpfRef.current = cleanCPF;
              setSolicitante({
                id: existingSolicitante.id,
                nomeCompleto: existingSolicitante.nomeCompleto || '',
                cpf: formatCPF(existingSolicitante.cpf || cleanCPF),
                telefone: existingSolicitante.telefone ? formatTelefone(existingSolicitante.telefone) : '',
                tipo: existingSolicitante.tipo || 'CIDADAO',
                codigoOng: existingSolicitante.codigoOng || '',
                responsavel: existingSolicitante.responsavel || '',
                endereco: existingSolicitante.endereco || '',
                email: existingSolicitante.email || ''
              });
              setMessage({ type: 'info', text: 'Solicitante já cadastrado no sistema.' });
            }
          }
        } catch (err) {
          console.warn('Erro ao verificar CPF do solicitante:', err);
        }
      })();
    }
  }, [solicitante.cpf, id, solicitanteType, activeTab]);

  const handleCodigoOngChange = (codigo: string) => {
    const clean = codigo.trim().toUpperCase();
    const foundOng = db.getSolicitanteByCodigoOng(clean);

    if (foundOng) {
      setSolicitante({
        id: foundOng.id,
        nomeCompleto: foundOng.nomeCompleto,
        cpf: foundOng.cpf,
        telefone: foundOng.telefone,
        tipo: 'ONG',
        codigoOng: foundOng.codigoOng || clean,
        responsavel: foundOng.responsavel || '',
        endereco: foundOng.endereco || '',
      });
      setMessage({ type: 'success', text: `ONG identificada pelo código ${foundOng.codigoOng}: ${foundOng.nomeCompleto}` });
    } else {
      setSolicitante((prev: any) => ({
        ...prev,
        codigoOng: codigo.toUpperCase(),
        tipo: 'ONG'
      }));
    }
  };

  const handleSelectOng = (selectedOng: Solicitante) => {
    setSolicitante({
      id: selectedOng.id,
      nomeCompleto: selectedOng.nomeCompleto,
      cpf: selectedOng.cpf,
      telefone: selectedOng.telefone,
      tipo: 'ONG',
      codigoOng: selectedOng.codigoOng || '',
      responsavel: selectedOng.responsavel || '',
      endereco: selectedOng.endereco || '',
    });
    setMessage({ type: 'success', text: `ONG ${selectedOng.nomeCompleto} selecionada automaticamente.` });
  };

  const handleInstitutionalChange = (type: 'PARTICULAR' | 'ONG' | 'BOMBEIROS' | 'PM' | 'AMBIENTAL' | 'DESCONHECIDO') => {
    setSolicitanteType(type);
    switch(type) {
      case 'BOMBEIROS':
        setSolicitante({ id: 'inst-bombeiros', nomeCompleto: 'Corpo de Bombeiros', cpf: 'INST-BOMBEIROS', telefone: '193', tipo: 'ORGAO_PUBLICO' });
        break;
      case 'PM':
        setSolicitante({ id: 'inst-pm', nomeCompleto: 'Polícia Militar', cpf: 'INST-PM', telefone: '190', tipo: 'ORGAO_PUBLICO' });
        break;
      case 'AMBIENTAL':
        setSolicitante({ id: 'inst-pa', nomeCompleto: 'Polícia Ambiental', cpf: 'INST-PA', telefone: '(35) 3429-1900', tipo: 'ORGAO_PUBLICO' });
        break;
      case 'DESCONHECIDO':
        setSolicitante({
          id: 'inst-desconhecido',
          nomeCompleto: 'Solicitante Desconhecido / Anônimo',
          cpf: 'DESC-ANONIMO',
          telefone: 'Não informado',
          tipo: 'DESCONHECIDO',
          codigoOng: '',
          responsavel: '',
          endereco: ''
        });
        break;
      case 'ONG': {
        const existingOngs = db.getOngs();
        if (existingOngs.length > 0) {
          const first = existingOngs[0];
          setSolicitante({
            id: first.id,
            nomeCompleto: first.nomeCompleto,
            cpf: first.cpf,
            telefone: first.telefone,
            tipo: 'ONG',
            codigoOng: first.codigoOng || 'ONG-01',
            responsavel: first.responsavel || '',
            endereco: first.endereco || ''
          });
        } else {
          setSolicitante({ nomeCompleto: '', cpf: '', telefone: '', tipo: 'ONG', codigoOng: 'ONG-01', responsavel: '', endereco: '' });
        }
        break;
      }
      case 'PARTICULAR':
      default:
        setSolicitante({ id: '', nomeCompleto: '', cpf: '', telefone: '', tipo: 'CIDADAO', codigoOng: '', responsavel: '', endereco: '' });
        break;
    }
  };

  const handleModeSwitch = (mode: 'RESGATE' | 'EXTERNO') => {
    setActiveTab(mode);
    setAnimal({ 
      ...animal, 
      temTutor: mode === 'EXTERNO',
      condicao: id
        ? animal.condicao
        : (mode === 'EXTERNO' ? AnimalCondicao.AGUARDANDO_ATENDIMENTO : AnimalCondicao.ACOLHIDO)
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        alert("A foto é muito grande. Escolha uma imagem de até 10MB.");
        return;
      }
      try {
        const compressedBlob = await compressImage(file, 1200, 0.82);
        const reader = new FileReader();
        reader.onloadend = () => {
          setAnimal({ ...animal, foto: reader.result as string });
        };
        reader.readAsDataURL(compressedBlob);
      } catch {
        const reader = new FileReader();
        reader.onloadend = () => {
          setAnimal({ ...animal, foto: reader.result as string });
        };
        reader.readAsDataURL(file);
      }
    }
  };

  const handleCadUnicoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        alert("Documento muito grande. Escolha um arquivo de até 5MB.");
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setTutor({ ...tutor, documentoCadUnico: reader.result as string });
      };
      reader.readAsDataURL(file);
    }
  };

  const handleOriginDocFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
    const ext = file.name.split('.').pop()?.toLowerCase();
    const isValidType = validTypes.includes(file.type.toLowerCase()) || ['pdf', 'jpg', 'jpeg', 'png'].includes(ext || '');

    if (!isValidType) {
      alert('Formato inválido. Apenas arquivos PDF, JPG e PNG são aceitos.');
      if (e.target) e.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert('Arquivo muito grande. O limite máximo permitido é de 5 MB.');
      if (e.target) e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setOriginDoc({
        nomeArquivo: file.name,
        tipoMime: file.type || (ext === 'pdf' ? 'application/pdf' : 'image/jpeg'),
        tamanhoBytes: file.size,
        arquivo: reader.result as string,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveOriginDoc = async () => {
    if (!window.confirm('Confirma a remoção da ficha de atendimento da clínica conveniada?')) {
      return;
    }
    setOriginDoc(null);
    if (originDocRef.current) {
      originDocRef.current.value = '';
    }
    if (id) {
      try {
        await deleteAnimalOriginDocument(id);
      } catch (_) {}
    }
  };

  const handleDownloadOriginDoc = () => {
    if (!originDoc?.arquivo) return;
    const link = document.createElement('a');
    link.href = originDoc.arquivo;
    link.download = originDoc.nomeArquivo || 'ficha_clinica_conveniada';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleViewOriginDoc = () => {
    if (!originDoc?.arquivo) return;
    setPreviewModalOpen(true);
  };

  const removeFoto = () => {
    setAnimal({ ...animal, foto: '' });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    const isExterno = activeTab === 'EXTERNO';

    if (isExterno) {
      if (tutor.cpf && tutor.cpf.trim() !== "" && !validateCPF(tutor.cpf)) {
        setMessage({ type: 'error', text: 'O CPF informado para o tutor é inválido.' });
        return;
      }
    } else {
      if (solicitanteType === 'PARTICULAR' && solicitante.cpf && solicitante.cpf.trim() !== "" && !validateCPF(solicitante.cpf)) {
        setMessage({ type: 'error', text: 'O CPF informado para o solicitante é inválido.' });
        return;
      }
    }

    if (isClinicaConveniada && !nomeClinica.trim()) {
      setMessage({ type: 'error', text: 'Por favor, informe o nome da clínica veterinária conveniada de origem.' });
      return;
    }

    if (!animal.nome || !animal.peso || !animal.corPelagem || !animal.motivo) {
      setMessage({ type: 'error', text: 'Preencha os campos obrigatórios do animal.' });
      return;
    }

    if (animal.microchipado && !animal.numeroMicrochip?.trim()) {
      setMessage({ type: 'error', text: 'Por favor, informe o código do microchip do animal.' });
      return;
    }

    try {
      setLoading(true);

      // 1. Upload de foto para o Supabase Storage (se for Base64 nova)
      let finalFoto = animal.foto;
      if (animal.foto && animal.foto.startsWith('data:image/')) {
        try {
          const photoTargetId = id || animal.id || `anim_${Date.now()}`;
          const uploadedUrl = await uploadAnimalPhoto(photoTargetId, animal.foto);
          if (uploadedUrl && !uploadedUrl.startsWith('data:image/')) {
            finalFoto = uploadedUrl;
          }
        } catch (uploadErr) {
          console.warn('Erro ao enviar foto para storage, mantendo original:', uploadErr);
        }
      }

      const targetAnimalId = animal.id || id || crypto.randomUUID();

      // 2. Resolve e persiste TUTOR ou SOLICITANTE no Supabase (Fonte Oficial)
      let finalTutorId = tutor.id || animal.tutorId;
      let finalSolId = solicitante.id || animal.solicitanteId;

      if (isExterno) {
        if (!finalTutorId && tutor.cpf && tutor.cpf.trim()) {
          const cleanCpf = tutor.cpf.replace(/\D/g, '');
          if (cleanCpf.length === 11) {
            const { data: existingTutorRow } = await supabase
              .from('tutores')
              .select('id')
              .or(`cpf.eq.${formatCPF(cleanCpf)},cpf.eq.${cleanCpf}`)
              .maybeSingle();
            if (existingTutorRow?.id) {
              finalTutorId = existingTutorRow.id;
            }
          }
        }
        if (!finalTutorId) {
          finalTutorId = crypto.randomUUID();
        }

        const tutorToSync: Tutor = {
          id: finalTutorId,
          nomeCompleto: tutor.nomeCompleto || 'Tutor Desconhecido',
          cpf: tutor.cpf ? formatCPF(tutor.cpf) : '',
          telefone: tutor.telefone ? formatTelefone(tutor.telefone) : '',
          endereco: tutor.endereco || '',
          temCadUnico: !!tutor.temCadUnico,
          documentoCadUnico: tutor.documentoCadUnico || '',
          dataCadastro: tutor.dataCadastro || new Date().toISOString()
        };

        const tutorSavedOk = await syncTutorToSupabase(tutorToSync);
        if (tutor.temCadUnico && tutor.documentoCadUnico && !tutorSavedOk) {
          throw new Error('Falha ao persistir o documento do CadÚnico no banco oficial. Verifique a conexão e tente novamente.');
        }

        // Atualiza no repositório local preservando o documento
        db.saveTutor(tutorToSync);
      } else {
        if (!finalSolId && solicitante.cpf && solicitante.cpf.trim() && solicitanteType === 'PARTICULAR') {
          const cleanCpf = solicitante.cpf.replace(/\D/g, '');
          if (cleanCpf.length === 11) {
            const { data: existingSolRow } = await supabase
              .from('solicitantes')
              .select('id')
              .or(`cpf.eq.${formatCPF(cleanCpf)},cpf.eq.${cleanCpf}`)
              .maybeSingle();
            if (existingSolRow?.id) {
              finalSolId = existingSolRow.id;
            }
          }
        }
        if (!finalSolId) {
          finalSolId = crypto.randomUUID();
        }

        const solToSync: Solicitante = {
          id: finalSolId,
          nomeCompleto: solicitante.nomeCompleto || 'Solicitante Desconhecido',
          cpf: (solicitanteType === 'PARTICULAR' && solicitante.cpf) ? formatCPF(solicitante.cpf) : (solicitante.cpf || ''),
          telefone: solicitante.telefone ? formatTelefone(solicitante.telefone) : '',
          tipo: solicitante.tipo || (solicitante.codigoOng ? 'ONG' : 'CIDADAO'),
          codigoOng: solicitante.codigoOng ? solicitante.codigoOng.trim().toUpperCase() : undefined,
          responsavel: solicitante.responsavel || '',
          endereco: solicitante.endereco || '',
          email: solicitante.email || ''
        };

        await syncSolicitanteToSupabase(solToSync);
      }

      // 3. Monta o animal com os vínculos oficiais corretos
      const animalToSave: Animal = {
        ...animal,
        id: targetAnimalId,
        foto: finalFoto,
        peso: Number(animal.peso) || 0,
        temTutor: isExterno,
        tutorId: isExterno ? finalTutorId : undefined,
        solicitanteId: !isExterno ? finalSolId : undefined,
        usuarioResponsavelId: animal.usuarioResponsavelId || user!.id,
        dataCadastro: animal.dataCadastro || new Date().toISOString()
      };

      // 4. Salva no Supabase (Fonte Oficial dos Dados)
      // Em edição cadastral sem alteração explícita de condição, preserva integralmente a condição oficial do Supabase.
      const isEditingExisting = Boolean(id);
      const preserveRemoteCondicao = isEditingExisting && !condicaoExplicitlyChangedRef.current;

      let previousRemoteCondicao: string | null = null;
      if (isEditingExisting) {
        try {
          const { data: latestRow } = await supabase
            .from('animals')
            .select('condicao')
            .eq('id', targetAnimalId)
            .maybeSingle();
          if (latestRow?.condicao) {
            previousRemoteCondicao = latestRow.condicao;
            if (preserveRemoteCondicao) {
              animalToSave.condicao = latestRow.condicao as AnimalCondicao;
            }
          }
        } catch (checkErr) {
          console.warn('Aviso ao verificar condição atual no Supabase antes da edição:', checkErr);
        }
      }

      const supabaseSuccess = await syncAnimalToSupabase(animalToSave, {
        preserveRemoteCondicao,
      });

      if (supabaseSuccess && !preserveRemoteCondicao && isEditingExisting && previousRemoteCondicao && previousRemoteCondicao !== animalToSave.condicao) {
        try {
          const { error: logErr } = await supabase.from('status_logs').insert({
            id: crypto.randomUUID(),
            animal_id: targetAnimalId,
            status_anterior: previousRemoteCondicao,
            status_novo: animalToSave.condicao,
            data_alteracao: new Date().toISOString(),
            usuario_id: user!.id,
          });
          if (logErr) {
            console.warn('Aviso ao registrar status_log na edição de condição:', logErr.message);
          }
        } catch (_) {}
      }

      // 4.1. Persistência da Ficha de Clínica Conveniada (Estrutura Dedicada e Desacoplada)
      if (isClinicaConveniada && originDoc) {
        try {
          await saveAnimalOriginDocument(targetAnimalId, {
            clinicaOrigem: nomeClinica.trim() || 'Clínica Conveniada',
            nomeArquivo: originDoc.nomeArquivo,
            tipoMime: originDoc.tipoMime,
            tamanhoBytes: originDoc.tamanhoBytes,
            arquivo: originDoc.arquivo,
          });
        } catch (originErr) {
          console.warn('Aviso ao persistir ficha de clínica conveniada:', originErr);
        }
      } else if (!isClinicaConveniada && id) {
        try {
          await deleteAnimalOriginDocument(targetAnimalId);
        } catch (_) {}
      }

      // 5. Atualiza cache local de forma consistente com os mesmos IDs (sem disparo paralelo redundante)
      const personaData = isExterno 
        ? { ...tutor, id: finalTutorId } 
        : { ...solicitante, id: finalSolId };

      try {
        db.saveAnimal(animalToSave, personaData, user!.id, { skipRemoteSync: true });
      } catch (cacheErr) {
        console.warn('Falha ao atualizar cache secundário (ignorado com segurança):', cacheErr);
      }

      if (supabaseSuccess) {
        setMessage({ type: 'success', text: 'Registro salvo no Supabase com sucesso!' });
      } else {
        setMessage({ type: 'success', text: 'Registro salvo com sucesso. Sincronização em nuvem em andamento.' });
      }

      setTimeout(() => navigate('/animais'), 1200);
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Ocorreu um erro ao salvar o registro.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => navigate(-1)} className="p-2 hover:bg-slate-200 rounded-full transition-colors"><ArrowLeft size={20} /></button>
        <div className="flex-1">
          <h2 className="text-2xl font-bold text-slate-900">{id ? 'Editar Cadastro' : 'Novo Registro SISBEM'}</h2>
          <p className="text-slate-500 text-xs font-medium">Entrada de animais e triagem de atendimento.</p>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-lg flex items-start gap-3 border animate-in fade-in slide-in-from-top-2 ${
          message.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 
          message.type === 'info' ? 'bg-blue-50 border-blue-200 text-blue-800' : 'bg-red-50 border-red-200 text-red-800'
        }`}>
          {message.type === 'success' ? <CheckCircle2 size={20} /> : message.type === 'info' ? <UserCheck size={20} /> : <AlertCircle size={20} />}
          <p className="text-sm font-medium">{message.text}</p>
        </div>
      )}

      {loadingInitial ? (
        <div className="bg-white p-16 rounded-2xl border-2 border-slate-100 shadow-sm text-center space-y-4 animate-in fade-in">
          <Loader2 className="w-10 h-10 animate-spin text-teal-600 mx-auto" />
          <h3 className="text-base font-black text-slate-800 uppercase tracking-tight">Carregando Cadastro do Animal e Tutor...</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">Sincronizando os dados oficiais da nuvem Supabase para este computador.</p>
        </div>
      ) : (
        <section className="bg-white rounded-2xl border-2 border-slate-100 shadow-sm overflow-hidden">
        <div className="bg-slate-50 p-6 border-b border-slate-100">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-slate-900 text-white rounded-lg">
              <UserCircle size={24} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 uppercase tracking-widest">Triagem Inicial</h3>
              <p className="text-[11px] text-slate-500 font-medium">Identifique o tipo de atendimento para prosseguir.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button 
              type="button"
              onClick={() => handleModeSwitch('RESGATE')}
              className={`flex items-center gap-4 p-5 rounded-2xl border-2 transition-all ${activeTab === 'RESGATE' ? 'bg-teal-600 border-teal-500 text-white shadow-lg shadow-teal-600/20' : 'bg-white border-slate-200 text-slate-500 hover:border-teal-200'}`}
            >
              <div className={`p-3 rounded-xl ${activeTab === 'RESGATE' ? 'bg-teal-500 text-white' : 'bg-slate-100 text-slate-400'}`}>
                <ClipboardList size={24} />
              </div>
              <div className="text-left">
                <p className={`text-[10px] font-black uppercase tracking-widest ${activeTab === 'RESGATE' ? 'text-teal-100' : 'text-slate-400'}`}>Animal Errante</p>
                <p className="text-sm font-black">Novo Resgate</p>
              </div>
            </button>

            <button 
              type="button"
              onClick={() => handleModeSwitch('EXTERNO')}
              className={`flex items-center gap-4 p-5 rounded-2xl border-2 transition-all ${activeTab === 'EXTERNO' ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-600/20' : 'bg-white border-slate-200 text-slate-500 hover:border-indigo-200'}`}
            >
              <div className={`p-3 rounded-xl ${activeTab === 'EXTERNO' ? 'bg-indigo-500 text-white' : 'bg-slate-100 text-slate-400'}`}>
                <HeartPulse size={24} />
              </div>
              <div className="text-left">
                <p className={`text-[10px] font-black uppercase tracking-widest ${activeTab === 'EXTERNO' ? 'text-indigo-100' : 'text-slate-400'}`}>Possui Tutor</p>
                <p className="text-sm font-black">Atendimento Externo</p>
              </div>
            </button>
          </div>
        </div>

        <div className="p-8">
          <form onSubmit={handleSubmit} className="space-y-12">
            {/* DADOS DO ANIMAL */}
            <div className="space-y-8 animate-in fade-in duration-500">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center border-b pb-4 gap-4">
                <h3 className={`text-xs font-black uppercase tracking-widest ${activeTab === 'EXTERNO' ? 'text-indigo-500' : 'text-teal-600'}`}>Dados do Animal</h3>
                <div className="flex items-center gap-3 p-2 bg-slate-50 rounded-xl border border-slate-200">
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-500">Condição Atual</label>
                  <select 
                    value={animal.condicao} 
                    onChange={e => {
                      condicaoExplicitlyChangedRef.current = true;
                      setAnimal({...animal, condicao: e.target.value as AnimalCondicao});
                    }} 
                    className="px-3 py-1.5 rounded-lg text-[10px] font-black border-none outline-none focus:ring-0 bg-white shadow-sm"
                  >
                    {Object.values(AnimalCondicao).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                <div className="md:col-span-1 space-y-3">
                  <label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2"><Camera size={14} /> Foto</label>
                  <div onClick={() => fileInputRef.current?.click()} className={`relative aspect-square rounded-3xl border-2 border-dashed flex flex-col items-center justify-center cursor-pointer transition-all overflow-hidden group ${animal.foto ? 'border-teal-500' : 'border-slate-300 hover:border-teal-400 hover:bg-slate-50'}`}>
                    {animal.foto ? (
                      <>
                        <img src={animal.foto} alt="Animal" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><p className="text-white text-[10px] font-bold uppercase tracking-widest">Alterar Foto</p></div>
                        <button type="button" onClick={(e) => { e.stopPropagation(); removeFoto(); }} className="absolute top-2 right-2 p-1.5 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors shadow-lg"><X size={14} /></button>
                      </>
                    ) : (
                      <>
                        <div className="p-4 bg-slate-100 rounded-full text-slate-400 mb-2 group-hover:text-teal-500 group-hover:bg-teal-50 transition-colors"><Upload size={24} /></div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Carregar Foto</p>
                      </>
                    )}
                    <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
                  </div>
                </div>

                <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase">Nome do Animal *</label><input type="text" required value={animal.nome} onChange={e => setAnimal({...animal, nome: e.target.value})} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none transition-all font-bold" /></div>
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-1.5"><Clock size={14} className="text-teal-600" /> Idade / Estimativa</label><input type="text" value={animal.idade || ''} onChange={e => setAnimal({...animal, idade: e.target.value})} placeholder="Ex: 2 anos, 6 meses, Filhote, Adulto..." className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none" /></div>
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase">Peso aproximado (kg) *</label><input type="number" step="0.1" required value={animal.peso} onChange={e => setAnimal({...animal, peso: e.target.value})} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none" /></div>
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase">Espécie *</label><select value={animal.especie} onChange={e => setAnimal({...animal, especie: e.target.value as Especie})} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none font-bold"><option value={Especie.CAO}>Cão</option><option value={Especie.GATO}>Gato</option></select></div>
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase">Raça *</label><input type="text" required value={animal.raca} onChange={e => setAnimal({...animal, raca: e.target.value})} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none" /></div>
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-1"><Palette size={14} /> Cor / Pelagem *</label><input type="text" required value={animal.corPelagem} onChange={e => setAnimal({...animal, corPelagem: e.target.value})} placeholder="Ex: Preto e Branco, Caramelo..." className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none" /></div>
                </div>

                <div className="col-span-1 md:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase">Porte *</label><div className="flex gap-4 pt-2">{Object.values(Porte).map(p => (<label key={p} className="flex items-center gap-2 cursor-pointer"><input type="radio" name="porte" value={p} checked={animal.porte === p} onChange={() => setAnimal({...animal, porte: p})} className="text-teal-600 focus:ring-teal-500 h-4 w-4" /><span className="text-sm font-medium text-slate-700">{p}</span></label>))}</div></div>
                  <div className="space-y-1"><label className="text-xs font-bold text-slate-500 uppercase">Sexo *</label><div className="flex gap-4 pt-2">{Object.values(Sexo).map(s => (<label key={s} className="flex items-center gap-2 cursor-pointer"><input type="radio" name="sexo" value={s} checked={animal.sexo === s} onChange={() => setAnimal({...animal, sexo: s})} className="text-teal-600 focus:ring-teal-500 h-4 w-4" /><span className="text-sm font-medium text-slate-700">{s}</span></label>))}</div></div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase">Castrado? *</label>
                    <div className="flex gap-4 pt-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="radio" name="castrado" checked={animal.castrado === true} onChange={() => setAnimal({...animal, castrado: true})} className="text-teal-600 focus:ring-teal-500 h-4 w-4" />
                        <span className="text-sm font-medium text-slate-700">Sim</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="radio" name="castrado" checked={animal.castrado === false} onChange={() => setAnimal({...animal, castrado: false})} className="text-teal-600 focus:ring-teal-500 h-4 w-4" />
                        <span className="text-sm font-medium text-slate-700">Não</span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="col-span-1 md:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-slate-100">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-1.5">
                      <Cpu size={14} className="text-teal-600" /> Animal Microchipado? *
                    </label>
                    <div className="flex gap-4 pt-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input 
                          type="radio" 
                          name="microchipado" 
                          checked={animal.microchipado === true} 
                          onChange={() => setAnimal({...animal, microchipado: true})} 
                          className="text-teal-600 focus:ring-teal-500 h-4 w-4" 
                        />
                        <span className="text-sm font-medium text-slate-700">Sim</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input 
                          type="radio" 
                          name="microchipado" 
                          checked={animal.microchipado === false} 
                          onChange={() => setAnimal({...animal, microchipado: false, numeroMicrochip: ''})} 
                          className="text-teal-600 focus:ring-teal-500 h-4 w-4" 
                        />
                        <span className="text-sm font-medium text-slate-700">Não</span>
                      </label>
                    </div>
                  </div>

                  {animal.microchipado && (
                    <div className="col-span-1 md:col-span-2 space-y-1 animate-in fade-in zoom-in-95">
                      <label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-1.5">
                        <QrCode size={14} className="text-teal-600" /> Código / Número do Microchip *
                      </label>
                      <input 
                        type="text" 
                        required={animal.microchipado} 
                        value={animal.numeroMicrochip || ''} 
                        onChange={e => setAnimal({...animal, numeroMicrochip: e.target.value})} 
                        placeholder="Digite o código do microchip (Ex: 981098101234567)" 
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none font-mono font-bold text-slate-800" 
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* SEÇÃO CONTEXTUAL: RESGATE OU ATENDIMENTO EXTERNO */}
            <div className="space-y-8 animate-in slide-in-from-left-4 duration-500">
              <div className="border-b pb-4">
                <h3 className={`text-xs font-black uppercase tracking-widest ${activeTab === 'EXTERNO' ? 'text-indigo-500' : 'text-teal-600'}`}>
                  {activeTab === 'EXTERNO' ? 'Dados da Consulta Clínica' : 'Informações do Resgate'}
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {activeTab === 'RESGATE' ? (
                  <>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2">
                        <MapPin size={14} /> Local do Resgate *
                      </label>
                      <input type="text" required value={animal.localResgate} onChange={e => setAnimal({...animal, localResgate: e.target.value})} placeholder="Onde o animal foi encontrado?" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2">
                        <Calendar size={14} /> Data do Resgate *
                      </label>
                      <input type="date" required value={animal.dataResgate} onChange={e => setAnimal({...animal, dataResgate: e.target.value})} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none" />
                    </div>
                    <div className="col-span-1 md:col-span-2 space-y-4">
                      <div className={`p-4 rounded-xl border-2 transition-all flex items-center justify-between ${animal.resgateSamuvet ? 'bg-teal-50 border-teal-500' : 'bg-slate-50 border-slate-200'}`}>
                        <div className="flex items-center gap-3">
                          <div className={`p-2 rounded-lg ${animal.resgateSamuvet ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-400'}`}><Ambulance size={20} /></div>
                          <div>
                            <p className="text-xs font-black uppercase tracking-tight text-slate-700">Resgate SAMUVET?</p>
                          </div>
                        </div>
                        <button type="button" onClick={() => setAnimal({...animal, resgateSamuvet: !animal.resgateSamuvet})} className={`px-6 py-2 rounded-lg font-black text-[10px] uppercase transition-all shadow-sm ${animal.resgateSamuvet ? 'bg-teal-600 text-white' : 'bg-white border border-slate-300 text-slate-400'}`}>
                          {animal.resgateSamuvet ? 'Sim' : 'Não'}
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="col-span-1 md:col-span-2 space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2">
                      <Calendar size={14} /> Data do Agendamento *
                    </label>
                    <input type="date" required value={animal.dataResgate} onChange={e => setAnimal({...animal, dataResgate: e.target.value})} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
                  </div>
                )}

                <div className="col-span-1 md:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase">
                    {activeTab === 'EXTERNO' ? 'Queixa Principal / Motivo da Consulta *' : 'Motivo do Resgate / Histórico *'}
                  </label>
                  <textarea required rows={3} value={animal.motivo} onChange={e => setAnimal({...animal, motivo: e.target.value})} placeholder={activeTab === 'EXTERNO' ? "Descreva o que o animal apresenta..." : "Relate as condições do resgate..."} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none resize-none" />
                </div>
              </div>
            </div>

            {/* SEÇÃO DINÂMICA: BANCO DE TUTORES OU BANCO DE SOLICITANTES */}
            <div className="space-y-8">
              <div className="border-b pb-4">
                <h3 className={`text-xs font-black uppercase tracking-widest ${activeTab === 'EXTERNO' ? 'text-indigo-500' : 'text-teal-600'}`}>
                  {activeTab === 'EXTERNO' ? 'Dados do Tutor (Responsável Legal)' : 'Origem da Solicitação (Resgate)'}
                </h3>
              </div>
              
              {activeTab === 'RESGATE' ? (
                <div className="space-y-8 animate-in zoom-in-95">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                      { type: 'PARTICULAR', label: 'Cidadão', icon: User },
                      { type: 'ONG', label: 'ONG / Entidade', icon: QrCode },
                      { type: 'BOMBEIROS', label: 'Bombeiros', icon: Flame },
                      { type: 'PM', label: 'Polícia Militar', icon: Shield },
                      { type: 'AMBIENTAL', label: 'Pol. Ambiental', icon: TreePine },
                      { type: 'DESCONHECIDO', label: 'Desconhecido', icon: HelpCircle }
                    ].map(({ type, label, icon: Icon }) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => handleInstitutionalChange(type as any)}
                        className={`flex flex-col items-center justify-center text-center gap-2 p-3 rounded-xl border-2 transition-all min-h-[76px] ${
                          solicitanteType === type 
                            ? 'bg-teal-50 border-teal-500 text-teal-700 font-bold shadow-sm ring-1 ring-teal-400' 
                            : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-100/70'
                        }`}
                      >
                        <Icon size={20} className={solicitanteType === type ? 'text-teal-600' : 'text-slate-400'} />
                        <span className="text-[10px] font-black uppercase tracking-tight">{label}</span>
                      </button>
                    ))}
                  </div>

                  {solicitanteType === 'DESCONHECIDO' ? (
                    <div className="p-5 bg-gradient-to-r from-slate-50 to-slate-100/80 border-2 border-dashed border-slate-300 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in shadow-inner">
                      <div className="flex items-center gap-3.5">
                        <div className="p-3 bg-slate-200 text-slate-600 rounded-xl shrink-0">
                          <HelpCircle size={24} />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-black text-slate-800 uppercase tracking-tight">Origem Desconhecida / Anônima</h4>
                            <span className="bg-slate-200 text-slate-700 text-[10px] font-mono font-black px-2 py-0.5 rounded">DESC-ANONIMO</span>
                          </div>
                          <p className="text-xs text-slate-500 max-w-xl leading-relaxed">
                            Animal recolhido diretamente pela equipe municipal em via pública, captura de rotina ou chamado/denúncia anônima sem solicitante formal identificado.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs font-black text-teal-700 bg-teal-50 border border-teal-200 px-3.5 py-2 rounded-xl shrink-0 shadow-sm">
                        <CheckCircle2 size={16} className="text-teal-600" />
                        <span>Dispensa CPF e Telefone</span>
                      </div>
                    </div>
                  ) : solicitanteType === 'ONG' ? (
                    <div className="space-y-6 bg-gradient-to-br from-teal-50/70 to-emerald-50/40 p-5 rounded-2xl border-2 border-teal-200 shadow-sm">
                      {/* Código da ONG com Busca Automática */}
                      <div className="space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <label className="text-xs font-black text-teal-900 uppercase tracking-wider flex items-center gap-2">
                            <QrCode size={18} className="text-teal-600" /> Código da ONG * (Preenchimento Automático)
                          </label>
                          <span className="text-[11px] text-teal-700 font-medium">Digite o código para preencher os dados da ONG instantaneamente</span>
                        </div>
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            required
                            value={solicitante.codigoOng || ''}
                            onChange={e => handleCodigoOngChange(e.target.value)}
                            placeholder="Ex: ONG-01, ONG-02, ONG-03..."
                            list="ongs-datalist"
                            className="w-full px-4 py-3 bg-white border-2 border-teal-500 rounded-xl focus:ring-4 focus:ring-teal-500/20 outline-none font-mono text-base font-black text-teal-950 shadow-sm uppercase tracking-wider"
                          />
                          <datalist id="ongs-datalist">
                            {ongs.map(o => (
                              <option key={o.id} value={o.codigoOng}>
                                {o.nomeCompleto} {o.responsavel ? `(${o.responsavel})` : ''}
                              </option>
                            ))}
                          </datalist>
                        </div>
                      </div>

                      {/* Chips de Seleção Rápida */}
                      {ongs.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-[10px] font-black text-teal-800 uppercase tracking-wider flex items-center gap-1">
                            <span>ONGs Cadastradas no Banco de Solicitantes:</span>
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {ongs.map(o => {
                              const isSelected = solicitante.codigoOng?.toUpperCase() === o.codigoOng?.toUpperCase();
                              return (
                                <button
                                  key={o.id}
                                  type="button"
                                  onClick={() => handleSelectOng(o)}
                                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                                    isSelected 
                                      ? 'bg-teal-600 text-white border-teal-600 shadow-md ring-2 ring-teal-300' 
                                      : 'bg-white text-slate-700 border-teal-200 hover:border-teal-400 hover:bg-teal-50'
                                  }`}
                                >
                                  <span className={`font-mono px-1.5 py-0.5 rounded text-[10px] font-black ${isSelected ? 'bg-teal-700 text-teal-100' : 'bg-teal-100 text-teal-800'}`}>
                                    {o.codigoOng}
                                  </span>
                                  <span>{o.nomeCompleto}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Dados Preenchidos da ONG */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider">Razão Social / Nome da ONG *</label>
                          <input
                            type="text"
                            required
                            value={solicitante.nomeCompleto}
                            onChange={e => setSolicitante({...solicitante, nomeCompleto: e.target.value})}
                            placeholder="Nome da ONG"
                            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none font-bold text-slate-800"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider">CNPJ / Documento *</label>
                          <input
                            type="text"
                            required
                            value={solicitante.cpf}
                            onChange={e => setSolicitante({...solicitante, cpf: e.target.value})}
                            placeholder="CNPJ ou Código"
                            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none font-mono text-slate-800"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider">Telefone / WhatsApp *</label>
                          <input
                            type="text"
                            required
                            value={solicitante.telefone}
                            onChange={e => setSolicitante({...solicitante, telefone: formatTelefone(e.target.value)})}
                            placeholder="(00) 00000-0000"
                            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none text-slate-800"
                          />
                        </div>
                        <div className="col-span-1 md:col-span-3 space-y-1">
                          <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider">Representante / Responsável da ONG</label>
                          <input
                            type="text"
                            value={solicitante.responsavel || ''}
                            onChange={e => setSolicitante({...solicitante, responsavel: e.target.value})}
                            placeholder="Nome do voluntário ou presidente responsável pelo resgate"
                            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none text-slate-800"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Nome do Solicitante *</label>
                        <input type="text" required value={solicitante.nomeCompleto} onChange={e => setSolicitante({...solicitante, nomeCompleto: e.target.value})} readOnly={['BOMBEIROS', 'PM', 'AMBIENTAL'].includes(solicitanteType)} className={`w-full px-4 py-2.5 border rounded-xl outline-none transition-all ${['BOMBEIROS', 'PM', 'AMBIENTAL'].includes(solicitanteType) ? 'bg-slate-100' : 'bg-slate-50'}`} />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">CPF *</label>
                        <input type="text" required value={solicitante.cpf} onChange={e => setSolicitante({...solicitante, cpf: solicitanteType === 'PARTICULAR' ? formatCPF(e.target.value) : e.target.value})} readOnly={solicitanteType !== 'PARTICULAR'} placeholder="000.000.000-00" className={`w-full px-4 py-2.5 border rounded-xl outline-none ${solicitanteType !== 'PARTICULAR' ? 'bg-slate-100' : 'bg-slate-50 font-mono'}`} />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Telefone *</label>
                        <input type="text" required value={solicitante.telefone} onChange={e => setSolicitante({...solicitante, telefone: formatTelefone(e.target.value)})} placeholder="(00) 00000-0000" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none" />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-6 animate-in zoom-in-95">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Nome Completo do Tutor *</label>
                      <input type="text" required value={tutor.nomeCompleto} onChange={e => setTutor({...tutor, nomeCompleto: e.target.value})} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">CPF do Tutor *</label>
                      <input type="text" required value={tutor.cpf} onChange={e => setTutor({...tutor, cpf: formatCPF(e.target.value)})} placeholder="000.000.000-00" className="w-full px-4 py-2.5 bg-indigo-50/30 border border-indigo-100 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-mono" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Telefone do Tutor *</label>
                      <input type="text" required value={tutor.telefone} onChange={e => setTutor({...tutor, telefone: formatTelefone(e.target.value)})} placeholder="(00) 00000-0000" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
                    </div>
                    <div className="col-span-1 md:col-span-3 space-y-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider flex items-center gap-1"><Home size={12} /> Endereço Residencial *</label>
                      <input type="text" required value={tutor.endereco} onChange={e => setTutor({...tutor, endereco: e.target.value})} placeholder="Rua, número, bairro, cidade..." className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
                    </div>

                    {/* OPÇÃO CADUNICO */}
                    <div className="col-span-1 md:col-span-3 pt-4 border-t border-slate-100">
                      <div className="flex flex-col md:flex-row gap-6 items-start md:items-center">
                        <div className="space-y-3">
                          <label className="text-[10px] font-black text-indigo-500 uppercase tracking-wider">Possui CadÚnico?</label>
                          <div className="flex gap-4">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input type="radio" checked={tutor.temCadUnico === true} onChange={() => setTutor({...tutor, temCadUnico: true})} className="text-indigo-600 focus:ring-indigo-500" />
                              <span className="text-sm font-bold text-slate-700">Sim</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input type="radio" checked={tutor.temCadUnico === false} onChange={() => setTutor({...tutor, temCadUnico: false, documentoCadUnico: ''})} className="text-indigo-600 focus:ring-indigo-500" />
                              <span className="text-sm font-bold text-slate-700">Não</span>
                            </label>
                          </div>
                        </div>

                        {tutor.temCadUnico && (
                          <div className="flex-1 w-full animate-in slide-in-from-left-2 duration-300">
                             <label className="text-[10px] font-black text-indigo-500 uppercase tracking-wider block mb-2">Comprovante CadÚnico (Anexar documento)</label>
                             <div 
                                onClick={() => cadUnicoRef.current?.click()}
                                className={`p-4 rounded-xl border-2 border-dashed transition-all flex items-center justify-between cursor-pointer ${tutor.documentoCadUnico ? 'bg-emerald-50 border-emerald-400' : 'bg-slate-50 border-slate-300 hover:border-indigo-400'}`}
                             >
                               <div className="flex items-center gap-3">
                                 {tutor.documentoCadUnico ? <CheckCircle className="text-emerald-500" /> : <Upload className="text-slate-400" />}
                                 <div>
                                   <p className="text-xs font-bold text-slate-700">{tutor.documentoCadUnico ? 'Documento anexado com sucesso' : 'Selecione o arquivo (PDF ou Imagem)'}</p>
                                   <p className="text-[10px] text-slate-400 uppercase">Máximo 5MB</p>
                                 </div>
                               </div>
                               {tutor.documentoCadUnico && (
                                 <button type="button" onClick={(e) => { e.stopPropagation(); setTutor({...tutor, documentoCadUnico: ''}); }} className="p-1.5 bg-red-100 text-red-600 rounded-lg hover:bg-red-200 transition-colors"><X size={14} /></button>
                               )}
                             </div>
                             <input type="file" ref={cadUnicoRef} onChange={handleCadUnicoFile} accept="image/*,application/pdf" className="hidden" />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* SEÇÃO: ENCAMINHAMENTO POR CLÍNICA VETERINÁRIA CONVENIADA */}
            <div className="space-y-6 pt-6 border-t border-slate-200">
              <div className="border-b pb-4">
                <h3 className="text-xs font-black uppercase tracking-widest text-slate-700 flex items-center gap-2">
                  <Building2 size={16} className="text-teal-600" />
                  Procedência do Animal
                </h3>
              </div>

              <div className="p-6 bg-slate-50/80 rounded-2xl border-2 border-slate-200/80 space-y-6">
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <label className="text-xs font-black text-slate-800 uppercase tracking-tight block">
                        Encaminhado por Clínica Veterinária Conveniada? *
                      </label>
                      <p className="text-[11px] text-slate-500 font-medium">
                        Identifique se o paciente foi encaminhado por uma clínica parceira conveniada ao município.
                      </p>
                    </div>

                    <div className="flex gap-3 shrink-0 pt-2 sm:pt-0">
                      <label className={`flex items-center gap-2 px-4 py-2 rounded-xl border-2 cursor-pointer transition-all ${
                        isClinicaConveniada 
                          ? 'bg-teal-50 border-teal-500 text-teal-800 font-bold shadow-sm ring-1 ring-teal-400' 
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}>
                        <input
                          type="radio"
                          name="isClinicaConveniada"
                          checked={isClinicaConveniada === true}
                          onChange={() => setIsClinicaConveniada(true)}
                          className="text-teal-600 focus:ring-teal-500"
                        />
                        <span className="text-sm font-bold">Sim</span>
                      </label>
                      <label className={`flex items-center gap-2 px-4 py-2 rounded-xl border-2 cursor-pointer transition-all ${
                        !isClinicaConveniada 
                          ? 'bg-slate-100 border-slate-400 text-slate-800 font-bold shadow-sm' 
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}>
                        <input
                          type="radio"
                          name="isClinicaConveniada"
                          checked={isClinicaConveniada === false}
                          onChange={() => {
                            if (originDoc) {
                              if (!window.confirm('Ao selecionar "Não", a ficha de atendimento anexada será desvinculada. Confirma?')) {
                                return;
                              }
                            }
                            setIsClinicaConveniada(false);
                            setNomeClinica('');
                            setOriginDoc(null);
                          }}
                          className="text-slate-600 focus:ring-slate-500"
                        />
                        <span className="text-sm font-bold">Não</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* CAMPOS CONDICIONAIS DA CLÍNICA CONVENIADA */}
                {isClinicaConveniada && (
                  <div className="space-y-6 pt-4 border-t border-slate-200 animate-in slide-in-from-top-2 duration-300">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                        <Building2 size={13} className="text-teal-600" /> Nome da Clínica Veterinária Conveniada de Origem *
                      </label>
                      <input
                        type="text"
                        required={isClinicaConveniada}
                        value={nomeClinica}
                        onChange={e => setNomeClinica(e.target.value)}
                        placeholder="Ex: Clínica Veterinária VetVida, Hospital Bicho Amigo..."
                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none font-bold text-slate-800"
                      />
                    </div>

                    {/* SEÇÃO: DOCUMENTAÇÃO DA CLÍNICA CONVENIADA */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                          <FileText size={13} className="text-teal-600" /> Documentação da Clínica Conveniada (Ficha de Atendimento)
                        </label>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase">Opcional</span>
                      </div>

                      {!originDoc ? (
                        <div
                          onClick={() => originDocRef.current?.click()}
                          className="p-6 rounded-2xl border-2 border-dashed border-slate-300 hover:border-teal-500 hover:bg-teal-50/40 transition-all flex flex-col items-center justify-center cursor-pointer text-center group bg-white"
                        >
                          <div className="p-3 bg-teal-50 text-teal-600 rounded-xl mb-2 group-hover:scale-110 transition-transform shadow-sm">
                            <Upload size={22} />
                          </div>
                          <p className="text-xs font-bold text-slate-700">Clique para anexar a ficha de atendimento da clínica conveniada</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">Formatos aceitos: PDF, JPG e PNG (Limite: 5 MB por arquivo)</p>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); originDocRef.current?.click(); }}
                            className="mt-3 px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-black uppercase tracking-wider transition-colors shadow-sm"
                          >
                            Anexar Ficha
                          </button>
                        </div>
                      ) : (
                        <div className="p-4 bg-white rounded-2xl border-2 border-teal-200 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in zoom-in-95">
                          <div className="flex items-center gap-3">
                            <div className="p-3 bg-teal-100 text-teal-800 rounded-xl shrink-0">
                              <FileCheck size={24} />
                            </div>
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-black text-slate-900 truncate max-w-xs sm:max-w-md" title={originDoc.nomeArquivo}>
                                  {originDoc.nomeArquivo}
                                </span>
                                <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded uppercase">
                                  Anexado
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500">
                                {originDoc.tipoMime.includes('pdf') || originDoc.nomeArquivo.toLowerCase().endsWith('.pdf') ? 'Documento PDF' : 'Imagem'} • {(originDoc.tamanhoBytes / 1024).toFixed(1)} KB
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 w-full sm:w-auto justify-end border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
                            <button
                              type="button"
                              onClick={handleViewOriginDoc}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors"
                              title="Visualizar documento"
                            >
                              <Eye size={14} /> Visualizar
                            </button>
                            <button
                              type="button"
                              onClick={handleDownloadOriginDoc}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors"
                              title="Baixar arquivo"
                            >
                              <Download size={14} /> Baixar
                            </button>
                            <button
                              type="button"
                              onClick={() => originDocRef.current?.click()}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-lg text-xs font-bold transition-colors"
                              title="Substituir arquivo"
                            >
                              <RefreshCw size={14} /> Substituir
                            </button>
                            <button
                              type="button"
                              onClick={handleRemoveOriginDoc}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold transition-colors"
                              title="Remover anexo"
                            >
                              <X size={14} /> Remover
                            </button>
                          </div>
                        </div>
                      )}

                      <input
                        type="file"
                        ref={originDocRef}
                        onChange={handleOriginDocFile}
                        accept="application/pdf,image/jpeg,image/png,image/jpg"
                        className="hidden"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-4 pt-6 border-t border-slate-100">
              <button type="button" onClick={() => navigate('/animais')} className="px-8 py-3 text-slate-600 font-bold hover:bg-slate-100 rounded-xl transition-colors">Cancelar</button>
              <button type="submit" disabled={loading} className={`flex items-center gap-2 px-12 py-3 text-white font-black rounded-xl shadow-lg disabled:opacity-50 transition-all ${activeTab === 'EXTERNO' ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-teal-600 hover:bg-teal-700'}`}>
                {loading ? 'Processando...' : <><Save size={18} /> {id ? 'Atualizar Registro' : (activeTab === 'EXTERNO' ? 'Registrar Atendimento' : 'Registrar Resgate')}</>}
              </button>
            </div>
          </form>
        </div>
      </section>
      )}

      {/* MODAL DE PRÉ-VISUALIZAÇÃO DA FICHA DA CLÍNICA CONVENIADA */}
      {previewModalOpen && originDoc && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <FileText size={18} className="text-teal-600" />
                <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight truncate max-w-md">
                  {originDoc.nomeArquivo}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadOriginDoc}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold transition-colors"
                >
                  <Download size={14} /> Baixar
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModalOpen(false)}
                  className="p-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100 flex items-center justify-center min-h-[400px]">
              {originDoc.tipoMime.includes('pdf') || originDoc.nomeArquivo.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  src={originDoc.arquivo}
                  className="w-full h-[65vh] rounded-lg border border-slate-300 bg-white"
                  title="Visualização da Ficha"
                />
              ) : (
                <img
                  src={originDoc.arquivo}
                  alt="Ficha de Atendimento"
                  className="max-h-[65vh] max-w-full object-contain rounded-lg border border-slate-300 shadow-md bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AnimalForm;
