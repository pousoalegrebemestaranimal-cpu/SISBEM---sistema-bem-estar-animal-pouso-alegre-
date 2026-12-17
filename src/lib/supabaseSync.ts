import { supabase } from './supabase';
import { safeSetLocalAnimals, safeSetLocalTutores, isBase64Photo, safeSetItem } from './safeStorage';
import {
  Animal,
  Solicitante,
  Tutor,
  Kennel,
  KennelOccupation,
  ClinicalRecord,
  AgendamentoCirurgia,
  StatusLog,
  User,
  AnimalCondicao,
  Especie,
  Porte,
  Sexo,
  KennelType,
  KennelConfig,
  CirurgiaStatus,
  CirurgiaPrioridade
} from '../../types';
import { isOccupationActive, mapRemoteOccupationWithKennel } from './supabaseQueries';

export interface SyncStats {
  lastSyncAt: string | null;
  status: 'idle' | 'syncing' | 'success' | 'error';
  lastError: string | null;
  counts: {
    animals: number;
    solicitantes: number;
    tutores: number;
    kennels: number;
    occupations: number;
    surgeries: number;
    records: number;
    users: number;
  };
}

let syncState: SyncStats = {
  lastSyncAt: null,
  status: 'idle',
  lastError: null,
  counts: {
    animals: 0,
    solicitantes: 0,
    tutores: 0,
    kennels: 0,
    occupations: 0,
    surgeries: 0,
    records: 0,
    users: 0,
  }
};

const listeners = new Set<(state: SyncStats) => void>();

export function subscribeSyncState(fn: (state: SyncStats) => void) {
  listeners.add(fn);
  fn({ ...syncState });
  return () => {
    listeners.delete(fn);
  };
}

function updateSyncState(patch: Partial<SyncStats>) {
  syncState = { ...syncState, ...patch };
  listeners.forEach(fn => fn({ ...syncState }));
  try {
    localStorage.setItem('sisbem_sync_stats', JSON.stringify(syncState));
  } catch (e) {
    // Ignore storage issues
  }
}

// Load cached sync state
try {
  const cached = localStorage.getItem('sisbem_sync_stats');
  if (cached) {
    syncState = { ...syncState, ...JSON.parse(cached), status: 'idle' };
  }
} catch (e) {
  // Ignore
}

/**
 * Normaliza campos nulos para evitar violações de integridade no Supabase
 */
function cleanString(str?: string | null): string | null {
  if (!str) return null;
  const t = str.trim();
  return t.length > 0 ? t : null;
}

export function normalizeEspecie(val: any): string {
  if (!val) return 'Cão';
  const s = String(val).toLowerCase().trim();
  if (s.includes('gat') || s.includes('felin')) return 'Gato';
  return 'Cão';
}

export function normalizePorte(val: any): string {
  if (!val) return 'Médio';
  const s = String(val).toLowerCase().trim();
  if (s.includes('peq') || s.includes('small')) return 'Pequeno';
  if (s.includes('gran') || s.includes('large')) return 'Grande';
  return 'Médio';
}

export function normalizeSexo(val: any): string {
  if (!val) return 'Macho';
  const s = String(val).toLowerCase().trim();
  if (s.includes('f') || s.includes('fêm') || s.includes('fem')) return 'Fêmea';
  return 'Macho';
}

export function normalizeCirurgiaTurno(val: any): 'MANHA' | 'TARDE' | 'INTEGRAL' {
  if (!val) return 'MANHA';
  const s = String(val).toUpperCase().trim();
  if (s.includes('TARDE')) return 'TARDE';
  if (s.includes('INTEGRAL')) return 'INTEGRAL';
  return 'MANHA';
}

export function normalizeCirurgiaStatus(val: any): 'Agendada' | 'Em Pré-operatório' | 'Realizada' | 'Cancelada' {
  if (!val) return 'Agendada';
  const s = String(val).trim();
  if (s === 'Em Pré-operatório' || s === 'Pre-operatorio' || s === 'Pre-operatório') return 'Em Pré-operatório';
  if (s === 'Realizada' || s === 'Concluída' || s === 'Concluida') return 'Realizada';
  if (s === 'Cancelada') return 'Cancelada';
  return 'Agendada';
}

export function normalizeCirurgiaPrioridade(val: any): 'Normal' | 'Urgente' | 'Fila de Espera' {
  if (!val) return 'Normal';
  const s = String(val).trim();
  if (s === 'Urgente') return 'Urgente';
  if (s === 'Fila de Espera' || s.includes('Espera')) return 'Fila de Espera';
  return 'Normal';
}

// ==============================================================================
// MAPEADORES: Local (camelCase) <-> Supabase (snake_case)
// ==============================================================================

export function mapSolicitanteToSupabase(s: Solicitante) {
  return {
    id: s.id,
    nome_completo: s.nomeCompleto || 'Não informado',
    cpf: s.cpf || 'Não informado',
    telefone: s.telefone || 'Não informado',
    tipo: s.tipo || 'CIDADAO',
    codigo_ong: cleanString(s.codigoOng),
    responsavel: cleanString(s.responsavel),
    endereco: cleanString(s.endereco),
    email: cleanString(s.email),
    observacoes: cleanString(s.observacoes),
  };
}

export function mapSupabaseToSolicitante(row: any): Solicitante {
  return {
    id: row.id,
    nomeCompleto: row.nome_completo,
    cpf: row.cpf,
    telefone: row.telefone,
    tipo: row.tipo || 'CIDADAO',
    codigoOng: row.codigo_ong || undefined,
    responsavel: row.responsavel || undefined,
    endereco: row.endereco || undefined,
    email: row.email || undefined,
    observacoes: row.observacoes || undefined,
  };
}

export function mapTutorToSupabase(t: Tutor) {
  return {
    id: t.id,
    nome_completo: t.nomeCompleto || 'Não informado',
    cpf: t.cpf || 'Não informado',
    telefone: t.telefone || 'Não informado',
    endereco: cleanString(t.endereco),
    tem_cad_unico: !!t.temCadUnico,
    documento_cad_unico: cleanString(t.documentoCadUnico),
    data_cadastro: cleanString(t.dataCadastro) || new Date().toISOString(),
  };
}

export function mapSupabaseToTutor(row: any): Tutor {
  return {
    id: row.id,
    nomeCompleto: row.nome_completo,
    cpf: row.cpf,
    telefone: row.telefone,
    endereco: row.endereco || undefined,
    temCadUnico: !!row.tem_cad_unico,
    documentoCadUnico: row.documento_cad_unico || undefined,
    dataCadastro: row.data_cadastro || new Date().toISOString(),
  };
}

export function mapKennelToSupabase(k: Kennel) {
  return {
    id: k.id,
    name: k.name,
    type: k.type,
    capacity: k.capacity || 1,
  };
}

export function mapSupabaseToKennel(row: any): Kennel {
  return {
    id: row.id,
    name: row.name,
    type: row.type as KennelType,
    capacity: row.capacity,
  };
}

export function mapAnimalToSupabase(
  a: Animal,
  existingUserIds?: Set<string>,
  existingSolIds?: Set<string>,
  existingTutorIds?: Set<string>
) {
  // Sanitiza Foreign Keys para que nunca violem restrições do Postgres
  const solId = cleanString(a.solicitanteId);
  const tutorId = cleanString(a.tutorId);
  const userRespId = cleanString(a.usuarioResponsavelId);

  const validSolId = (existingSolIds && solId) ? (existingSolIds.has(solId) ? solId : null) : solId;
  const validTutorId = (existingTutorIds && tutorId) ? (existingTutorIds.has(tutorId) ? tutorId : null) : tutorId;
  const validUserRespId = (existingUserIds && userRespId) ? (existingUserIds.has(userRespId) ? userRespId : null) : (userRespId || null);

  return {
    id: a.id,
    nome: a.nome || 'Sem Nome',
    peso: typeof a.peso === 'number' ? a.peso : parseFloat(String(a.peso || 0)) || 0,
    idade: cleanString(a.idade),
    cor_pelagem: a.corPelagem || 'Não informada',
    especie: normalizeEspecie(a.especie),
    raca: cleanString(a.raca) || 'SRD',
    porte: normalizePorte(a.porte),
    sexo: normalizeSexo(a.sexo),
    castrado: !!a.castrado,
    microchipado: !!a.microchipado,
    numero_microchip: cleanString(a.numeroMicrochip),
    tem_tutor: !!a.temTutor,
    local_resgate: a.localResgate || 'Não informado',
    data_resgate: cleanString(a.dataResgate) || new Date().toISOString(),
    motivo: a.motivo || '',
    data_cadastro: cleanString(a.dataCadastro) || new Date().toISOString(),
    usuario_responsavel_id: validUserRespId,
    solicitante_id: validSolId,
    tutor_id: validTutorId,
    condicao: a.condicao || AnimalCondicao.ACOLHIDO,
    resgate_samuvet: !!a.resgateSamuvet,
    responsavel_samuvet: cleanString(a.responsavelSamuvet),
    foto: cleanString(a.foto),
    data_obito: cleanString(a.dataObito),
    causa_obito: cleanString(a.causaObito),
    data_soltura: cleanString(a.dataSoltura),
    local_soltura: cleanString(a.localSoltura),
    data_adocao: cleanString(a.dataAdocao),
    adotante_nome: a.adotante ? cleanString(a.adotante.nome) : null,
    adotante_cpf: a.adotante ? cleanString(a.adotante.cpf) : null,
    adotante_telefone: a.adotante ? cleanString(a.adotante.telefone) : null,
    necessita_internacao: !!a.necessitaInternacao,
    tipo_acomodacao_sugerida: a.tipoAcomodacaoSugerida || null,
    justificativa_internacao: cleanString(a.justificativaInternacao),
    data_internacao: cleanString(a.dataInternacao),
  };
}

export function mapSupabaseToAnimal(row: any): Animal {
  return {
    id: row.id,
    nome: row.nome,
    peso: Number(row.peso) || 0,
    idade: row.idade || undefined,
    corPelagem: row.cor_pelagem,
    especie: row.especie as Especie,
    raca: row.raca,
    porte: row.porte as Porte,
    sexo: row.sexo as Sexo,
    castrado: !!row.castrado,
    microchipado: !!row.microchipado,
    numeroMicrochip: row.numero_microchip || undefined,
    temTutor: !!row.tem_tutor,
    localResgate: row.local_resgate,
    dataResgate: row.data_resgate,
    motivo: row.motivo || '',
    dataCadastro: row.data_cadastro,
    usuarioResponsavelId: row.usuario_responsavel_id || '1',
    solicitanteId: row.solicitante_id || '',
    tutorId: row.tutor_id || undefined,
    condicao: row.condicao as AnimalCondicao,
    resgateSamuvet: !!row.resgate_samuvet,
    responsavelSamuvet: row.responsavel_samuvet || undefined,
    foto: row.foto || undefined,
    dataObito: row.data_obito || undefined,
    causaObito: row.causa_obito || undefined,
    dataSoltura: row.data_soltura || undefined,
    localSoltura: row.local_soltura || undefined,
    dataAdocao: row.data_adocao || undefined,
    adotante: row.adotante_nome ? {
      nome: row.adotante_nome,
      cpf: row.adotante_cpf || '',
      telefone: row.adotante_telefone || '',
    } : undefined,
    necessitaInternacao: !!row.necessita_internacao,
    tipoAcomodacaoSugerida: row.tipo_acomodacao_sugerida as KennelType || undefined,
    justificativaInternacao: row.justificativa_internacao || undefined,
    dataInternacao: row.data_internacao || undefined,
    emAtendimentoVetId: row.em_atendimento_vet_id || undefined,
    emAtendimentoInicio: row.em_atendimento_inicio || undefined,
  };
}

export function mapOccupationToSupabase(occ: KennelOccupation) {
  return {
    id: occ.id,
    kennel_id: occ.kennelId,
    animal_id: occ.animalId,
    entry_date: cleanString(occ.entryDate) || new Date().toISOString(),
    exit_date: cleanString(occ.exitDate),
    vet_id: occ.vetId || '1',
    clinical_record_id: cleanString(occ.clinicalRecordId),
    justification: occ.justification || 'Acomodação inicial',
  };
}

export function mapSupabaseToOccupation(row: any): KennelOccupation & { kennel?: Kennel; animal?: any; animals?: any } {
  const kennelData = row.kennels ? {
    id: row.kennels.id,
    name: row.kennels.name,
    type: row.kennels.type,
    capacity: Number(row.kennels.capacity) || 1
  } : (row.kennel || undefined);

  const animalData = row.animals || row.animal || undefined;

  return {
    id: row.id,
    kennelId: row.kennel_id || row.kennelId,
    animalId: row.animal_id || row.animalId,
    entryDate: row.entry_date || row.entryDate,
    exitDate: row.exit_date !== undefined ? (row.exit_date || undefined) : row.exitDate,
    vetId: row.vet_id || row.vetId,
    clinicalRecordId: row.clinical_record_id !== undefined ? (row.clinical_record_id || undefined) : row.clinicalRecordId,
    justification: row.justification,
    kennel: kennelData,
    animal: animalData,
    animals: animalData
  };
}

export function mapSurgeryToSupabase(
  s: AgendamentoCirurgia,
  existingUserIds?: Set<string>,
  existingAnimalIds?: Set<string>
) {
  const vetId = cleanString(s.veterinarioResponsavelId);
  const criadorId = cleanString(s.usuarioCriadorId) || '1';
  const validVetId = vetId || null;
  const validCriadorId = criadorId;

  return {
    id: s.id,
    animal_id: s.animalId,
    data_agendada: s.dataAgendada || new Date().toISOString().split('T')[0],
    horario: cleanString(s.horario) || '08:00',
    turno: s.turno || 'MANHA',
    tipo_cirurgia: s.tipoCirurgia || 'Castração',
    status: s.status || CirurgiaStatus.AGENDADA,
    prioridade: s.prioridade || CirurgiaPrioridade.NORMAL,
    veterinario_responsavel_id: validVetId,
    veterinario_responsavel_nome: cleanString(s.veterinarioResponsavelNome),
    observacoes_pre_operatorias: cleanString(s.observacoesPreOperatorias),
    observacoes_pos_operatorias: cleanString(s.observacoesPosOperatorias),
    receitas_pos_operatorias: s.receitasPosOperatorias || [],
    data_realizacao: cleanString(s.dataRealizacao),
    realizada_por_id: (existingUserIds && existingUserIds.size > 0 ? (s.realizadaPorId && existingUserIds.has(s.realizadaPorId) ? s.realizadaPorId : null) : (s.realizadaPorId || null)),
    realizada_por_nome: cleanString(s.realizadaPorNome),
    motivo_cancelamento: cleanString(s.motivoCancelamento),
    data_cadastro: cleanString(s.dataCadastro) || new Date().toISOString(),
    usuario_criador_id: validCriadorId,
  };
}

export function mapSupabaseToSurgery(row: any): AgendamentoCirurgia {
  return {
    id: row.id,
    animalId: row.animal_id,
    dataAgendada: row.data_agendada,
    horario: row.horario || undefined,
    turno: row.turno || 'MANHA',
    tipoCirurgia: row.tipo_cirurgia,
    status: row.status as CirurgiaStatus,
    prioridade: row.prioridade as CirurgiaPrioridade,
    veterinarioResponsavelId: row.veterinario_responsavel_id || undefined,
    veterinarioResponsavelNome: row.veterinario_responsavel_nome || undefined,
    observacoesPreOperatorias: row.observacoes_pre_operatorias || undefined,
    observacoesPosOperatorias: row.observacoes_pos_operatorias || undefined,
    receitasPosOperatorias: row.receitas_pos_operatorias || undefined,
    dataRealizacao: row.data_realizacao || undefined,
    realizadaPorId: row.realizada_por_id || undefined,
    realizadaPorNome: row.realizada_por_nome || undefined,
    motivoCancelamento: row.motivo_cancelamento || undefined,
    dataCadastro: row.data_cadastro,
    usuarioCriadorId: row.usuario_criador_id,
  };
}

export function mapRecordToSupabase(
  r: ClinicalRecord,
  existingUserIds?: Set<string>,
  existingAnimalIds?: Set<string>
) {
  const vetId = cleanString(r.veterinarioId);
  // Preserva RIGOROSAMENTE o identificador do profissional veterinário responsável
  // NUNCA força ou substitui por '1' se houver identificador original informado
  let validVetId = vetId;
  if (!validVetId) {
    validVetId = (existingUserIds && existingUserIds.size > 0)
      ? (existingUserIds.values().next().value || '1')
      : '1';
  }

  let obsGerais = cleanString(r.observacoesGerais) || '';
  if (r.necessitaCurativo) {
    const curativoTag = `[CURATIVO:SIM]\nLocal: ${r.curativoLocal || ''}\nDescrição: ${r.curativoDescricao || ''}\nFrequência: ${r.curativoFrequencia || ''}\nOrientações: ${r.curativoOrientacoes || ''}\n[/CURATIVO]`;
    if (!obsGerais.includes('[CURATIVO:SIM]')) {
      obsGerais = obsGerais ? `${obsGerais}\n\n${curativoTag}` : curativoTag;
    }
  } else if (r.necessitaCurativo === false) {
    const curativoTag = `[CURATIVO:NAO][/CURATIVO]`;
    if (!obsGerais.includes('[CURATIVO:NAO]')) {
      obsGerais = obsGerais ? `${obsGerais}\n\n${curativoTag}` : curativoTag;
    }
  }

  return {
    id: r.id,
    animal_id: r.animalId,
    veterinario_id: validVetId,
    data_atendimento: cleanString(r.dataAtendimento) || new Date().toISOString(),
    inativo: !!r.inativo,
    vacinas: cleanString(r.vacinas),
    parasitas: cleanString(r.parasitas),
    temperatura: cleanString(r.temperatura),
    peso: cleanString(r.peso),
    mucosa: cleanString(r.mucosa),
    palpacao_abdominal: cleanString(r.palpacaoAbdominal),
    hidratacao: cleanString(r.hidratacao),
    ausculta_cardiaca: cleanString(r.auscultaCardiaca),
    ausculta_pulmonar: cleanString(r.auscultaPulmonar),
    frequencia_cardiaca: cleanString(r.frequenciaCardiaca),
    frequencia_respiratoria: cleanString(r.frequenciaRespiratoria),
    observacoes_gerais: cleanString(obsGerais),
    exames_solicitados: cleanString(r.examesSolicitados),
    tratamento_ambulatorial: cleanString(r.tratamentoAmbulatorial),
    diagnostico_clinico: cleanString(r.diagnosticoClinico),
    status_resultante: r.statusResultante || AnimalCondicao.ACOLHIDO,
    data_obito: cleanString(r.dataObito),
    causa_obito: cleanString(r.causaObito),
    data_soltura: cleanString(r.dataSoltura),
    local_soltura: cleanString(r.localSoltura),
    recommended_kennel_type: r.recommendedKennelType || null,
    accommodation_justification: cleanString(r.accommodationJustification),
    necessita_internacao: !!r.necessitaInternacao,
    v10_aplicada: !!r.v10Aplicada,
    v10_data: cleanString(r.v10Data),
    antirrabica_aplicada: !!r.antirrabicaAplicada,
    antirrabica_data: cleanString(r.antirrabicaData),
    vermifugo_aplicado: !!r.vermifugoAplicado,
    vermifugo_data: cleanString(r.vermifugoData),
    microchip_aplicado: !!r.microchipAplicado,
    numero_microchip_aplicado: cleanString(r.numeroMicrochipAplicado),
  };
}

export function mapSupabaseToRecord(row: any): ClinicalRecord {
  let necessitaCurativo: boolean = row.necessita_curativo !== undefined ? !!row.necessita_curativo : false;
  let curativoLocal: string = row.curativo_local || '';
  let curativoDescricao: string = row.curativo_descricao || '';
  let curativoFrequencia: string = row.curativo_frequencia || '';
  let curativoOrientacoes: string = row.curativo_orientacoes || '';
  let rawObs: string = row.observacoes_gerais || '';

  if (rawObs.includes('[CURATIVO:SIM]')) {
    necessitaCurativo = true;
    const match = rawObs.match(/\[CURATIVO:SIM\]([\s\S]*?)\[\/CURATIVO\]/);
    if (match && match[1]) {
      const content = match[1];
      const localM = content.match(/Local:\s*([^\n]*)/i);
      const descM = content.match(/Descrição:\s*([\s\S]*?)(?=\n(?:Frequência|Orientações):|$)/i);
      const freqM = content.match(/Frequência:\s*([^\n]*)/i);
      const orientM = content.match(/Orientações:\s*([\s\S]*?)$/i);
      if (localM && localM[1]) curativoLocal = localM[1].trim();
      if (descM && descM[1]) curativoDescricao = descM[1].trim();
      if (freqM && freqM[1]) curativoFrequencia = freqM[1].trim();
      if (orientM && orientM[1]) curativoOrientacoes = orientM[1].trim();
    }
    rawObs = rawObs.replace(/\n*\s*\[CURATIVO:SIM\][\s\S]*?\[\/CURATIVO\]\s*\n*/g, '').trim();
  } else if (rawObs.includes('[CURATIVO:NAO]')) {
    necessitaCurativo = false;
    rawObs = rawObs.replace(/\n*\s*\[CURATIVO:NAO\][\s\S]*?\[\/CURATIVO\]\s*\n*/g, '').trim();
  }

  return {
    id: row.id,
    animalId: row.animal_id,
    veterinarioId: row.veterinario_id,
    dataAtendimento: row.data_atendimento,
    inativo: !!row.inativo,
    vacinas: row.vacinas || '',
    parasitas: row.parasitas || '',
    temperatura: row.temperatura || '',
    peso: row.peso || '',
    mucosa: row.mucosa || '',
    palpacaoAbdominal: row.palpacao_abdominal || '',
    hidratacao: row.hidratacao || '',
    auscultaCardiaca: row.ausculta_cardiaca || '',
    auscultaPulmonar: row.ausculta_pulmonar || '',
    frequenciaCardiaca: row.frequencia_cardiaca || '',
    frequenciaRespiratoria: row.frequencia_respiratoria || '',
    observacoesGerais: rawObs,
    examesSolicitados: row.exames_solicitados || '',
    tratamentoAmbulatorial: row.tratamento_ambulatorial || '',
    diagnosticoClinico: row.diagnostico_clinico || '',
    receitas: [],
    statusResultante: row.status_resultante as AnimalCondicao,
    dataObito: row.data_obito || undefined,
    causaObito: row.causa_obito || undefined,
    dataSoltura: row.data_soltura || undefined,
    localSoltura: row.local_soltura || undefined,
    recommendedKennelType: row.recommended_kennel_type as KennelType || undefined,
    accommodationJustification: row.accommodation_justification || undefined,
    necessitaInternacao: !!row.necessita_internacao,
    v10Aplicada: !!row.v10_aplicada,
    v10Data: row.v10_data || undefined,
    antirrabicaAplicada: !!row.antirrabica_aplicada,
    antirrabicaData: row.antirrabica_data || undefined,
    vermifugoAplicado: !!row.vermifugo_aplicado,
    vermifugoData: row.vermifugo_data || undefined,
    microchipAplicado: !!row.microchip_aplicado,
    numeroMicrochipAplicado: row.numero_microchip_aplicado || undefined,
    necessitaCurativo,
    curativoLocal: curativoLocal || undefined,
    curativoDescricao: curativoDescricao || undefined,
    curativoFrequencia: curativoFrequencia || undefined,
    curativoOrientacoes: curativoOrientacoes || undefined,
  };
}

export function mapUserToSupabase(u: any, credentialHash?: string | null) {
  const payload: any = {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    crmv: cleanString(u.crmv),
    matricula: cleanString(u.matricula),
    email: cleanString(u.email),
  };
  return payload;
}

export function mapSupabaseToUser(row: any): any {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    crmv: row.crmv || undefined,
    matricula: row.matricula || undefined,
    email: row.email || undefined,
  };
}

// ==============================================================================
// OPERAÇÕES INDIVIDUAIS DE SINCRONIZAÇÃO (Pushes em tempo real)
// ==============================================================================

export async function syncAnimalToSupabase(
  animal: Animal,
  options?: { preserveRemoteCondicao?: boolean }
) {
  try {
    let validSolId: string | null = cleanString(animal.solicitanteId);
    let validTutorId: string | null = cleanString(animal.tutorId);
    let validUserId: string | null = cleanString(animal.usuarioResponsavelId);

    // 1. Garante que o solicitante exista no Supabase se houver solicitanteId
    if (validSolId) {
      const { data: solExists } = await supabase.from('solicitantes').select('id').eq('id', validSolId).maybeSingle();
      if (!solExists) {
        try {
          const localSolList = JSON.parse(localStorage.getItem('sisbem_solicitantes') || '[]');
          const localSol = localSolList.find((s: any) => s.id === validSolId);
          if (localSol) {
            const solPayload = mapSolicitanteToSupabase(localSol);
            const { error: solErr } = await supabase.from('solicitantes').upsert([solPayload]);
            if (solErr) {
              console.warn('Solicitante não pôde ser sincronizado:', solErr.message);
              validSolId = null;
            }
          } else {
            validSolId = null;
          }
        } catch {
          validSolId = null;
        }
      }
    }

    // 2. Garante que o tutor exista no Supabase se houver tutorId
    if (validTutorId) {
      const { data: tutExists } = await supabase.from('tutores').select('id').eq('id', validTutorId).maybeSingle();
      if (!tutExists) {
        try {
          const localTutList = JSON.parse(localStorage.getItem('sisbem_tutores') || '[]');
          const localTut = localTutList.find((t: any) => t.id === validTutorId);
          if (localTut) {
            const tutPayload = mapTutorToSupabase(localTut);
            const { error: tutErr } = await supabase.from('tutores').upsert([tutPayload]);
            if (tutErr) {
              console.warn('Tutor não pôde ser sincronizado:', tutErr.message);
              validTutorId = null;
            }
          } else {
            validTutorId = null;
          }
        } catch {
          validTutorId = null;
        }
      }
    }

    // 3. Verifica se usuarioResponsavelId existe em users no Supabase
    if (validUserId) {
      const { data: userExists } = await supabase.from('users').select('id').eq('id', validUserId).maybeSingle();
      if (!userExists) {
        validUserId = null;
      }
    }

    const payload = {
      id: animal.id,
      nome: animal.nome || 'Sem Nome',
      peso: typeof animal.peso === 'number' ? animal.peso : parseFloat(String(animal.peso || 0)) || 0,
      idade: cleanString(animal.idade),
      cor_pelagem: animal.corPelagem || 'Não informada',
      especie: normalizeEspecie(animal.especie),
      raca: cleanString(animal.raca) || 'SRD',
      porte: normalizePorte(animal.porte),
      sexo: normalizeSexo(animal.sexo),
      castrado: !!animal.castrado,
      microchipado: !!animal.microchipado,
      numero_microchip: cleanString(animal.numeroMicrochip),
      tem_tutor: !!animal.temTutor,
      local_resgate: animal.localResgate || 'Não informado',
      data_resgate: cleanString(animal.dataResgate) || new Date().toISOString(),
      motivo: animal.motivo || '',
      data_cadastro: cleanString(animal.dataCadastro) || new Date().toISOString(),
      usuario_responsavel_id: validUserId,
      solicitante_id: validSolId,
      tutor_id: validTutorId,
      condicao: animal.condicao || AnimalCondicao.ACOLHIDO,
      resgate_samuvet: !!animal.resgateSamuvet,
      responsavel_samuvet: cleanString(animal.responsavelSamuvet),
      foto: cleanString(animal.foto),
      data_obito: cleanString(animal.dataObito),
      causa_obito: cleanString(animal.causaObito),
      data_soltura: cleanString(animal.dataSoltura),
      local_soltura: cleanString(animal.localSoltura),
      data_adocao: cleanString(animal.dataAdocao),
      adotante_nome: animal.adotante ? cleanString(animal.adotante.nome) : null,
      adotante_cpf: animal.adotante ? cleanString(animal.adotante.cpf) : null,
      adotante_telefone: animal.adotante ? cleanString(animal.adotante.telefone) : null,
      necessita_internacao: !!animal.necessitaInternacao,
      tipo_acomodacao_sugerida: animal.tipoAcomodacaoSugerida || null,
      justificativa_internacao: cleanString(animal.justificativaInternacao),
      data_internacao: cleanString(animal.dataInternacao),
    };

    let syncedAnimal = animal;

    if (options?.preserveRemoteCondicao && animal.id) {
      const { data: existingRow, error: fetchErr } = await supabase
        .from('animals')
        .select('id, condicao')
        .eq('id', animal.id)
        .maybeSingle();

      if (fetchErr) {
        console.error('Supabase syncAnimal fetch error:', fetchErr.message, fetchErr);
        return false;
      }

      if (existingRow) {
        const { condicao: _ignoredCondicao, ...cadastralPayload } = payload;
        const { error: updErr } = await supabase
          .from('animals')
          .update(cadastralPayload)
          .eq('id', animal.id);

        if (updErr) {
          console.error('Supabase syncAnimal update error:', updErr.message, updErr);
          return false;
        }
        syncedAnimal = { ...animal, condicao: existingRow.condicao as AnimalCondicao };
      } else {
        const { error } = await supabase.from('animals').upsert([payload]);
        if (error) {
          console.error('Supabase syncAnimal error:', error.message, error);
          return false;
        }
      }
    } else {
      const { error } = await supabase.from('animals').upsert([payload]);
      if (error) {
        console.error('Supabase syncAnimal error:', error.message, error);
        return false;
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sisbem-animals-changed', {
        detail: { action: 'saved', animal: syncedAnimal }
      }));
    }

    return true;
  } catch (err) {
    console.error('Supabase syncAnimal exception:', err);
    return false;
  }
}

export async function deleteAnimalFromSupabase(animalId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase.from('animals').delete().eq('id', animalId);
    if (error) {
      console.warn('Erro ao deletar animal no Supabase:', error.message);
      return { success: false, error: error.message };
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sisbem-animals-changed', {
        detail: { action: 'deleted', animalId }
      }));
    }
    return { success: true };
  } catch (err: any) {
    console.error('Exceção ao deletar animal no Supabase:', err);
    return { success: false, error: err?.message || 'Falha na conexão com o banco de dados.' };
  }
}

export async function syncSolicitanteToSupabase(solicitante: Solicitante) {
  try {
    const payload = mapSolicitanteToSupabase(solicitante);
    const { error } = await supabase.from('solicitantes').upsert([payload]);
    if (error) {
      console.warn('Supabase syncSolicitante error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    return false;
  }
}

export async function deleteSolicitanteFromSupabase(id: string) {
  try {
    await supabase.from('solicitantes').delete().eq('id', id);
    return true;
  } catch (err) {
    return false;
  }
}

export async function syncTutorToSupabase(tutor: Tutor): Promise<boolean> {
  try {
    let docToPersist = cleanString(tutor.documentoCadUnico);

    // REGRA DE PROTEÇÃO ABSOLUTA DO CADÚNICO:
    // Se a cópia local não possui documento anexado, busca o documento já existente no Supabase para não sobrescrevê-lo com NULL.
    if (!docToPersist && tutor.id) {
      const { data: existingRemote } = await supabase
        .from('tutores')
        .select('documento_cad_unico, tem_cad_unico')
        .eq('id', tutor.id)
        .maybeSingle();

      if (existingRemote?.documento_cad_unico) {
        docToPersist = existingRemote.documento_cad_unico;
        tutor.documentoCadUnico = existingRemote.documento_cad_unico;
        // Atualiza o cache local para mantê-lo íntegro com metadados leves (sem Base64 no localStorage)
        try {
          const localList: Tutor[] = JSON.parse(localStorage.getItem('sisbem_tutores') || '[]');
          const idx = localList.findIndex(t => t.id === tutor.id);
          if (idx >= 0) {
            localList[idx].temCadUnico = true;
            safeSetLocalTutores(localList);
          }
        } catch {}
      }
    }

    const payload = {
      id: tutor.id,
      nome_completo: tutor.nomeCompleto || 'Não informado',
      cpf: tutor.cpf || 'Não informado',
      telefone: tutor.telefone || 'Não informado',
      endereco: cleanString(tutor.endereco),
      tem_cad_unico: !!tutor.temCadUnico,
      documento_cad_unico: docToPersist,
      data_cadastro: cleanString(tutor.dataCadastro) || new Date().toISOString(),
    };

    const { error } = await supabase.from('tutores').upsert([payload]);
    if (error) {
      console.error('Supabase syncTutor error:', error.message);
      return false;
    }

    // Confirmação estrita de persistência quando documento foi enviado ou preservado
    if (docToPersist) {
      const { data: verified, error: verifyErr } = await supabase
        .from('tutores')
        .select('documento_cad_unico')
        .eq('id', tutor.id)
        .maybeSingle();

      if (verifyErr || !verified?.documento_cad_unico) {
        console.error('Falha ao confirmar persistência do CadÚnico no Supabase:', verifyErr?.message);
        return false;
      }
    }

    return true;
  } catch (err) {
    console.error('Supabase syncTutor exception:', err);
    return false;
  }
}

export async function deleteTutorFromSupabase(id: string) {
  try {
    await supabase.from('tutores').delete().eq('id', id);
    return true;
  } catch (err) {
    return false;
  }
}

export async function syncSurgeryToSupabaseDetailed(surgery: AgendamentoCirurgia): Promise<{ success: boolean; error?: string }> {
  try {
    const payload = mapSurgeryToSupabase(surgery);
    const { error } = await supabase.from('surgeries').upsert([payload]);
    if (error) {
      console.warn('Supabase syncSurgery error:', error.message);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    const msg = err?.message || 'Erro de rede ao gravar cirurgia';
    console.warn('Supabase syncSurgery exception:', msg);
    return { success: false, error: msg };
  }
}

export async function syncSurgeryToSupabase(surgery: AgendamentoCirurgia) {
  const res = await syncSurgeryToSupabaseDetailed(surgery);
  return res.success;
}

export async function deleteSurgeryFromSupabase(id: string) {
  try {
    await supabase.from('surgeries').delete().eq('id', id);
    return true;
  } catch (err) {
    return false;
  }
}

export async function syncRecordToSupabaseDetailed(record: ClinicalRecord): Promise<{ success: boolean; error?: string }> {
  try {
    const payload = mapRecordToSupabase(record);
    const { error } = await supabase.from('clinical_records').upsert([payload]);
    if (error) {
      console.warn('Supabase syncRecord error:', error.message);
      return { success: false, error: error.message };
    }

    // Sincroniza prescrições vinculadas ao prontuário
    if (record.receitas && record.receitas.length > 0) {
      try {
        const prescPayload = record.receitas.map(p => ({
          id: p.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now()}-${Math.random()}`),
          animal_id: record.animalId,
          prontuario_id: record.id,
          veterinario_id: cleanString(record.veterinarioId) || cleanString(p.veterinarioId) || '1',
          medicamento: cleanString(p.medicamento) || 'Medicamento',
          dosagem: cleanString(p.dosagem) || '',
          via: cleanString(p.via) || 'Oral',
          frequencia: cleanString(p.frequencia) || '',
          duracao: cleanString(p.duracao) || '',
          observacoes: cleanString(p.observacoes),
          data_emissao: cleanString(p.dataEmissao) || cleanString(record.dataAtendimento) || new Date().toISOString()
        }));
        await supabase.from('prescriptions').upsert(prescPayload);
      } catch (pErr) {
        console.warn('Aviso ao sincronizar prescrições no Supabase:', pErr);
      }
    }

    // Sincroniza encaminhamentos vinculados ao prontuário e ao animal
    if (record.encaminhamentos && record.encaminhamentos.length > 0) {
      try {
        const refPayload = record.encaminhamentos.map(r => {
          const rawLocal = cleanString(r.localSugerido) || '';
          const localWithTag = rawLocal.includes('[PRONTUARIO:')
            ? rawLocal
            : (rawLocal ? `${rawLocal} [PRONTUARIO:${record.id}]` : `[PRONTUARIO:${record.id}]`);

          return {
            id: r.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ref-${Date.now()}-${Math.random()}`),
            animal_id: record.animalId,
            veterinario_id: cleanString(record.veterinarioId) || cleanString(r.veterinarioId) || '1',
            especialidade: cleanString(r.especialidade) || 'Geral',
            motivo: cleanString(r.motivo) || '',
            local_sugerido: localWithTag,
            urgencia: r.urgencia || 'MEDIA',
            data_emissao: cleanString(r.dataEmissao) || cleanString(record.dataAtendimento) || new Date().toISOString()
          };
        });
        await supabase.from('referrals').upsert(refPayload);
      } catch (rfErr) {
        console.warn('Aviso ao sincronizar encaminhamentos no Supabase:', rfErr);
      }
    }

    // Sincroniza exames laboratoriais anexados
    if (record.examesLaboratoriais && record.examesLaboratoriais.length > 0) {
      try {
        const examPayload = record.examesLaboratoriais.map(e => ({
          id: e.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ex-${Date.now()}-${Math.random()}`),
          prontuario_id: record.id,
          nome_exame: cleanString(e.nomeExame) || 'Exame',
          arquivo: e.arquivo,
          data_anexo: cleanString(e.dataAnexo) || new Date().toISOString()
        }));
        await supabase.from('exam_files').upsert(examPayload);
      } catch (eErr) {
        console.warn('Aviso ao sincronizar exames laboratoriais no Supabase:', eErr);
      }
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Falha de comunicação ao gravar prontuário no Supabase.' };
  }
}

export async function syncRecordToSupabase(record: ClinicalRecord) {
  const res = await syncRecordToSupabaseDetailed(record);
  return res.success;
}

export async function deleteRecordFromSupabase(id: string) {
  try {
    await supabase.from('prescriptions').delete().eq('prontuario_id', id);
    await supabase.from('exam_files').delete().eq('prontuario_id', id);
    await supabase.from('clinical_records').delete().eq('id', id);
    return true;
  } catch (err) {
    return false;
  }
}

export async function syncKennelToSupabase(kennel: Kennel) {
  try {
    const payload = mapKennelToSupabase(kennel);
    const { error } = await supabase.from('kennels').upsert([payload]);
    return !error;
  } catch (err) {
    return false;
  }
}

export async function syncOccupationToSupabase(occupation: KennelOccupation): Promise<boolean> {
  try {
    // 1. Prevenção de FK: Garantir que o animal existe no Supabase
    let validAnimalId = occupation.animalId;
    const { data: animalExists } = await supabase.from('animals').select('id').eq('id', validAnimalId).single();
    if (!animalExists) {
      const localAnimals: Animal[] = JSON.parse(localStorage.getItem('sisbem_animals') || '[]');
      const foundAnimal = localAnimals.find(a => a.id === validAnimalId);
      if (foundAnimal) {
        await syncAnimalToSupabase(foundAnimal);
      }
    }

    // 2. Prevenção de FK: Garantir que a baia existe no Supabase
    let validKennelId = occupation.kennelId;
    const { data: kennelExists } = await supabase.from('kennels').select('id').eq('id', validKennelId).single();
    if (!kennelExists) {
      const localKennels: Kennel[] = JSON.parse(localStorage.getItem('sisbem_kennels') || '[]');
      const foundKennel = localKennels.find(k => k.id === validKennelId);
      if (foundKennel) {
        const { data: sameNameKennel } = await supabase.from('kennels').select('id').eq('name', foundKennel.name).limit(1).single();
        if (sameNameKennel?.id) {
          validKennelId = sameNameKennel.id;
          occupation.kennelId = validKennelId;
        } else {
          await supabase.from('kennels').upsert([mapKennelToSupabase(foundKennel)]);
        }
      }
    }

    const payload = mapOccupationToSupabase({
      ...occupation,
      kennelId: validKennelId
    });

    const { error } = await supabase.from('kennel_occupations').upsert([payload]);
    if (error) {
      console.warn('Supabase syncOccupation error:', error.message, error);
      return false;
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sisbem-occupations-changed', {
        detail: { action: 'saved', occupation }
      }));
      window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));
    }

    return true;
  } catch (err) {
    console.warn('Supabase syncOccupation exception:', err);
    return false;
  }
}

export async function deleteOccupationFromSupabase(id: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('kennel_occupations').delete().eq('id', id);
    if (!error && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sisbem-occupations-changed', {
        detail: { action: 'deleted', id }
      }));
      window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));
    }
    return !error;
  } catch (err) {
    return false;
  }
}

// Fila de bloqueio em memória por animal para serializar requisições simultâneas de alocação/movimentação e evitar condição de corrida
const inFlightAnimalAllocations = new Map<string, Promise<{ success: boolean; occupation?: KennelOccupation & { kennel?: Kennel }; error?: string }>>();

/**
 * Registra a alocação de um animal em uma baia diretamente no Supabase.
 * - Suporta transação atômica via RPC allocate_kennel_atomic (se criada no PostgreSQL)
 * - Serializa requisições por animal via mutex em memória evitando condições de corrida
 * - Encerra automaticamente qualquer ocupação ativa anterior do animal no Supabase (exit_date = now)
 * - Insere a nova ocupação com exit_date = null
 * - Confirma o salvamento no Supabase
 * - Atualiza seletivamente o cache local e despacha eventos
 */
export async function allocateKennelInSupabase(allocation: {
  kennelId: string;
  animalId: string;
  vetId: string;
  justification?: string;
  id?: string;
}): Promise<{ success: boolean; occupation?: KennelOccupation & { kennel?: Kennel }; error?: string }> {
  // Serialização por animal: se já houver uma alocação em trânsito para este mesmo animal, aguarda sua conclusão
  const activeTask = inFlightAnimalAllocations.get(allocation.animalId);
  if (activeTask) {
    try {
      await activeTask;
    } catch (_) {}
  }

  const runAllocation = async (): Promise<{ success: boolean; occupation?: KennelOccupation & { kennel?: Kennel }; error?: string }> => {
    try {
      const now = new Date().toISOString();
      let targetKennelId = allocation.kennelId;

      // 1. Garantir que a baia existe no Supabase por ID ou por nome
      const { data: kennelExists } = await supabase.from('kennels').select('id, name, type, capacity').eq('id', targetKennelId).maybeSingle();
      let kennelData: Kennel | undefined = kennelExists ? {
        id: kennelExists.id,
        name: kennelExists.name,
        type: kennelExists.type,
        capacity: Number(kennelExists.capacity) || 1
      } : undefined;

      if (!kennelExists) {
        const localKennels: Kennel[] = JSON.parse(localStorage.getItem('sisbem_kennels') || '[]');
        const foundKennel = localKennels.find(k => k.id === targetKennelId);
        if (foundKennel) {
          const { data: sameNameKennel } = await supabase.from('kennels').select('id, name, type, capacity').eq('name', foundKennel.name).limit(1).maybeSingle();
          if (sameNameKennel?.id) {
            targetKennelId = sameNameKennel.id;
            kennelData = {
              id: sameNameKennel.id,
              name: sameNameKennel.name,
              type: sameNameKennel.type,
              capacity: Number(sameNameKennel.capacity) || 1
            };
          } else {
            await supabase.from('kennels').upsert([mapKennelToSupabase(foundKennel)]);
            kennelData = foundKennel;
          }
        }
      }

      // 2. Tentativa Atômica via RPC allocate_kennel_atomic (se provisionada no Supabase)
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('allocate_kennel_atomic', {
          p_animal_id: allocation.animalId,
          p_kennel_id: targetKennelId,
          p_vet_id: allocation.vetId || '1',
          p_justification: allocation.justification || 'Alocação de baia',
          p_new_id: allocation.id || null
        });

        if (!rpcErr && rpcData && (rpcData as any).id) {
          const mappedRpcOccupation: KennelOccupation & { kennel?: Kennel } = {
            id: (rpcData as any).id,
            kennelId: (rpcData as any).kennel_id,
            animalId: (rpcData as any).animal_id,
            entryDate: (rpcData as any).entry_date,
            exitDate: (rpcData as any).exit_date || undefined,
            vetId: (rpcData as any).vet_id,
            clinicalRecordId: (rpcData as any).clinical_record_id || undefined,
            justification: (rpcData as any).justification || '',
            kennel: (rpcData as any).kennels ? {
              id: (rpcData as any).kennels.id,
              name: (rpcData as any).kennels.name,
              type: (rpcData as any).kennels.type,
              capacity: Number((rpcData as any).kennels.capacity) || 1
            } : kennelData
          };

          try {
            const localOccs: KennelOccupation[] = JSON.parse(localStorage.getItem('sisbem_occupations') || '[]');
            const updatedLocal = localOccs.map(o => {
              if (o.animalId === allocation.animalId && (!o.exitDate || String(o.exitDate).trim() === '' || o.exitDate === 'null')) {
                return { ...o, exitDate: now };
              }
              return o;
            });
            updatedLocal.push(mappedRpcOccupation);
            localStorage.setItem('sisbem_occupations', JSON.stringify(updatedLocal));
          } catch (e) {}

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sisbem-occupations-changed', {
              detail: { action: 'allocated', occupation: mappedRpcOccupation, animalId: allocation.animalId }
            }));
            window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));
          }

          return { success: true, occupation: mappedRpcOccupation };
        }
      } catch (_) {
        // Fallback gracioso para a execução em duas etapas caso a RPC não esteja instalada no banco
      }

      // 3. Encerrar todas as ocupações ativas anteriores deste animal no Supabase
      const { error: closeErr } = await supabase
        .from('kennel_occupations')
        .update({ exit_date: now })
        .eq('animal_id', allocation.animalId)
        .is('exit_date', null);

      if (closeErr) {
        console.warn('Aviso ao encerrar ocupação anterior no Supabase:', closeErr.message);
      }

      // 4. Inserir a nova ocupação ativa no Supabase
      const newOccId = allocation.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `occ-${Date.now()}`);
      const insertPayload = {
        id: newOccId,
        kennel_id: targetKennelId,
        animal_id: allocation.animalId,
        entry_date: now,
        exit_date: null,
        vet_id: allocation.vetId || '1',
        clinical_record_id: null,
        justification: allocation.justification || 'Alocação de baia'
      };

      const { data: inserted, error: insertErr } = await supabase
        .from('kennel_occupations')
        .insert([insertPayload])
        .select('*, kennels(*)')
        .single();

      if (insertErr) {
        console.error('Erro ao inserir ocupação no Supabase:', insertErr);
        return { success: false, error: insertErr.message };
      }

      const mappedOccupation: KennelOccupation & { kennel?: Kennel } = {
        id: inserted.id,
        kennelId: inserted.kennel_id,
        animalId: inserted.animal_id,
        entryDate: inserted.entry_date,
        exitDate: inserted.exit_date || undefined,
        vetId: inserted.vet_id,
        clinicalRecordId: inserted.clinical_record_id || undefined,
        justification: inserted.justification || '',
        kennel: inserted.kennels ? {
          id: inserted.kennels.id,
          name: inserted.kennels.name,
          type: inserted.kennels.type,
          capacity: Number(inserted.kennels.capacity) || 1
        } : kennelData
      };

      // 5. Atualização seletiva do cache local para este animal
      try {
        moduleCacheTimestamps.occupations = 0;
        const localOccs: KennelOccupation[] = JSON.parse(localStorage.getItem('sisbem_occupations') || '[]');
        const updatedLocal = localOccs.map(o => {
          if (o.animalId === allocation.animalId && (!o.exitDate || String(o.exitDate).trim() === '' || o.exitDate === 'null')) {
            return { ...o, exitDate: now };
          }
          return o;
        });
        updatedLocal.push(mappedOccupation);
        localStorage.setItem('sisbem_occupations', JSON.stringify(updatedLocal));
      } catch (e) {}

      // 6. Notificar interface sobre a mudança
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sisbem-occupations-changed', {
          detail: { action: 'allocated', occupation: mappedOccupation, animalId: allocation.animalId }
        }));
        window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));
      }

      return { success: true, occupation: mappedOccupation };
    } catch (err: any) {
      console.error('Exceção ao alocar baia no Supabase:', err);
      return { success: false, error: err?.message || 'Falha ao registrar alocação no Supabase' };
    }
  };

  const taskPromise = runAllocation().finally(() => {
    if (inFlightAnimalAllocations.get(allocation.animalId) === taskPromise) {
      inFlightAnimalAllocations.delete(allocation.animalId);
    }
  });

  inFlightAnimalAllocations.set(allocation.animalId, taskPromise);
  return taskPromise;
}

/**
 * Retira o animal da baia atual no Supabase (desalocação / alta da baia).
 * - Define a data/hora de saída (exit_date = now)
 * - Registra justificativa opcional
 * - Confirma a alteração no Supabase
 * - Atualiza o cache local e despacha eventos
 */
export async function releaseKennelInSupabase(
  animalId: string,
  releaseJustification?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const now = new Date().toISOString();

    // 1. Busca ocupações ativas para atualizar com justificativa
    const { data: activeOccs } = await supabase
      .from('kennel_occupations')
      .select('id, justification')
      .eq('animal_id', animalId)
      .is('exit_date', null);

    if (activeOccs && activeOccs.length > 0) {
      for (const occ of activeOccs) {
        const updatedJustification = releaseJustification
          ? `${occ.justification || ''} (Desalocado: ${releaseJustification})`.trim()
          : occ.justification;

        await supabase
          .from('kennel_occupations')
          .update({
            exit_date: now,
            justification: updatedJustification
          })
          .eq('id', occ.id);
      }
    } else {
      await supabase
        .from('kennel_occupations')
        .update({ exit_date: now })
        .eq('animal_id', animalId)
        .is('exit_date', null);
    }

    // 2. Atualização seletiva do cache local
    try {
      moduleCacheTimestamps.occupations = 0;
      const localOccs: KennelOccupation[] = JSON.parse(localStorage.getItem('sisbem_occupations') || '[]');
      let changed = false;
      const updatedLocal = localOccs.map(o => {
        if (o.animalId === animalId && (!o.exitDate || String(o.exitDate).trim() === '' || o.exitDate === 'null')) {
          changed = true;
          return {
            ...o,
            exitDate: now,
            justification: releaseJustification
              ? `${o.justification || ''} (Desalocado: ${releaseJustification})`.trim()
              : o.justification
          };
        }
        return o;
      });
      if (changed) {
        localStorage.setItem('sisbem_occupations', JSON.stringify(updatedLocal));
      }
    } catch (e) {}

    // 3. Notificar interface
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sisbem-occupations-changed', {
        detail: { action: 'released', animalId }
      }));
      window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));
    }

    return { success: true };
  } catch (err: any) {
    console.error('Exceção ao desalocar baia no Supabase:', err);
    return { success: false, error: err?.message || 'Falha ao desalocar animal no Supabase' };
  }
}

export async function syncUserToSupabase(user: any) {
  try {
    const payload = mapUserToSupabase(user);
    const { error } = await supabase.from('users').upsert([payload]);
    if (error) {
      console.warn('Supabase syncUser info:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    return false;
  }
}

export async function deleteUserFromSupabase(id: string) {
  try {
    await supabase.from('users').delete().eq('id', id);
    return true;
  } catch (err) {
    return false;
  }
}

export interface SystemConfigsPayload {
  configs: KennelConfig[];
  version: number;
  updatedAt: string;
  updatedBy?: {
    id?: string;
    name?: string;
    username?: string;
    role?: string;
  };
}

export function parseSystemConfigs(raw: any): {
  configs: KennelConfig[];
  version: number;
  updatedAt: string;
  updatedBy: any;
} | null {
  if (!raw) return null;
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(data)) {
      return {
        configs: data,
        version: 1,
        updatedAt: new Date().toISOString(),
        updatedBy: null
      };
    }
    if (data && Array.isArray(data.configs)) {
      return {
        configs: data.configs,
        version: typeof data.version === 'number' ? data.version : 1,
        updatedAt: data.updatedAt || new Date().toISOString(),
        updatedBy: data.updatedBy || null
      };
    }
  } catch (e) {
    console.warn('Erro ao decodificar configurações do sistema:', e);
  }
  return null;
}

export async function syncKennelConfigsToSupabase(
  configs: KennelConfig[],
  expectedVersion?: number,
  currentUser?: any
): Promise<{ success: boolean; version?: number; updatedAt?: string; error?: string }> {
  try {
    // 1. Controle de Permissões: Apenas administradores podem persistir alterações
    if (currentUser && currentUser.role !== 'ADMIN') {
      return {
        success: false,
        error: 'Permissão negada: Somente usuários administradores podem salvar configurações institucionais.'
      };
    }

    // 2. Consulta estado atual remoto para concorrência e integridade
    const { data: remoteRow, error: fetchErr } = await supabase
      .from('solicitantes')
      .select('observacoes, created_at')
      .eq('id', 'system-configs-v1')
      .maybeSingle();

    if (fetchErr) {
      console.warn('Erro ao verificar versão remota de configurações:', fetchErr.message);
    }

    let remoteVersion = 0;
    if (remoteRow?.observacoes) {
      const parsed = parseSystemConfigs(remoteRow.observacoes);
      if (parsed) {
        remoteVersion = parsed.version;
      }
    }

    // Se uma versão esperada foi informada e a versão remota é estritamente superior, houve conflito concorrente
    if (expectedVersion !== undefined && remoteVersion > expectedVersion) {
      return {
        success: false,
        error: `Conflito de concorrência: A configuração foi atualizada recentemente por outro administrador (versão atual: ${remoteVersion}). Por favor, recarregue os dados antes de salvar.`
      };
    }

    const nextVersion = Math.max(remoteVersion, expectedVersion || 0) + 1;
    const now = new Date().toISOString();
    const updatedBy = currentUser ? {
      id: currentUser.id,
      name: currentUser.name,
      username: currentUser.username,
      role: currentUser.role
    } : null;

    const payloadObj: SystemConfigsPayload = {
      configs,
      version: nextVersion,
      updatedAt: now,
      updatedBy: updatedBy || undefined
    };

    const payload = {
      id: 'system-configs-v1',
      nome_completo: 'Configurações do Sistema (SISBEM)',
      cpf: 'CONFIG-SYSTEM',
      telefone: '0000',
      tipo: 'ORGAO_PUBLICO',
      observacoes: JSON.stringify(payloadObj),
      created_at: now
    };

    const { error } = await supabase.from('solicitantes').upsert([payload]);
    if (error) {
      console.warn('Supabase syncKennelConfigs aviso:', error.message);
      return { success: false, error: error.message };
    }

    return {
      success: true,
      version: nextVersion,
      updatedAt: now
    };
  } catch (err: any) {
    console.warn('Erro syncKennelConfigsToSupabase:', err);
    return { success: false, error: err?.message || 'Falha de comunicação com o banco central' };
  }
}

export async function syncKennelsFullToSupabase(kennels: Kennel[]): Promise<boolean> {
  try {
    if (!kennels || kennels.length === 0) return true;

    // 1. Mapeia e insere/atualiza todas as baias no Supabase em lotes
    const payload = kennels.map(mapKennelToSupabase);
    for (let i = 0; i < payload.length; i += 50) {
      const batch = payload.slice(i, i + 50);
      const { error } = await supabase.from('kennels').upsert(batch);
      if (error) {
        console.warn('Erro ao salvar lote de baias no Supabase:', error.message);
      }
    }

    // 2. Busca os IDs remotos para remover as que foram excluídas (redução de quantidade)
    const { data: remoteKennels } = await supabase.from('kennels').select('id');
    if (remoteKennels && remoteKennels.length > 0) {
      const localIds = new Set(kennels.map(k => k.id));
      const toDelete = remoteKennels.map((rk: any) => rk.id).filter(id => !localIds.has(id));
      if (toDelete.length > 0) {
        for (let i = 0; i < toDelete.length; i += 50) {
          const delBatch = toDelete.slice(i, i + 50);
          await supabase.from('kennels').delete().in('id', delBatch);
        }
      }
    }

    return true;
  } catch (err) {
    console.warn('Erro syncKennelsFullToSupabase:', err);
    return false;
  }
}

// ==============================================================================
// SINCRONIZAÇÃO COMPLETA BIDIRECIONAL
// ==============================================================================

/**
 * Envia todos os dados locais do SISBEM para o banco de dados do Supabase.
 * Ordem estrita para respeitar chaves estrangeiras:
 * 1. Solicitantes, Tutores, Kennels, Usuários
 * 2. Animais
 * 3. Prontuários, Cirurgias, Ocupações de Baias
 */
export async function syncAllLocalDataToSupabase(dbInstance: any): Promise<{
  success: boolean;
  counts: SyncStats['counts'];
  errors: string[];
}> {
  updateSyncState({ status: 'syncing', lastError: null });
  const errors: string[] = [];
  const counts: SyncStats['counts'] = {
    animals: 0,
    solicitantes: 0,
    tutores: 0,
    kennels: 0,
    occupations: 0,
    surgeries: 0,
    records: 0,
    users: 0,
  };

  try {
    // 1. Kennels (proteção: se o banco central já possui baias cadastradas, mantém as oficiais e evita sobrescrita por cache local)
    const { count: remoteKennelsCount } = await supabase.from('kennels').select('*', { count: 'exact', head: true });
    const localKennels: Kennel[] = dbInstance.getKennels() || [];
    if (localKennels.length > 0 && (!remoteKennelsCount || remoteKennelsCount === 0)) {
      const payload = localKennels.map(mapKennelToSupabase);
      const { error } = await supabase.from('kennels').upsert(payload);
      if (error) errors.push(`Baias: ${error.message}`);
      else counts.kennels = localKennels.length;
    } else if (remoteKennelsCount && remoteKennelsCount > 0) {
      counts.kennels = remoteKennelsCount;
    }

    // 2. Solicitantes
    const localSol: Solicitante[] = dbInstance.getSolicitantes() || [];
    if (localSol.length > 0) {
      const payload = localSol.map(mapSolicitanteToSupabase);
      const { error } = await supabase.from('solicitantes').upsert(payload);
      if (error) errors.push(`Solicitantes: ${error.message}`);
      else counts.solicitantes = localSol.length;
    }

    // 3. Tutores - Preservação estrita de documentos do CadÚnico
    const localTutores: Tutor[] = dbInstance.getTutores() || [];
    if (localTutores.length > 0) {
      // Consulta documentos existentes no Supabase para nunca sobrescrever com NULL
      let remoteDocMap = new Map<string, string>();
      try {
        const { data: remoteDocs } = await supabase
          .from('tutores')
          .select('id, documento_cad_unico')
          .not('documento_cad_unico', 'is', null);
        (remoteDocs || []).forEach((r: any) => {
          if (r.id && r.documento_cad_unico) {
            remoteDocMap.set(r.id, r.documento_cad_unico);
          }
        });
      } catch (e) {
        console.warn('Aviso ao consultar documentos existentes no Supabase:', e);
      }

      const payload = localTutores.map(t => {
        const remoteDoc = remoteDocMap.get(t.id);
        const docToPersist = cleanString(t.documentoCadUnico) || remoteDoc || null;
        return {
          id: t.id,
          nome_completo: t.nomeCompleto || 'Não informado',
          cpf: t.cpf || 'Não informado',
          telefone: t.telefone || 'Não informado',
          endereco: cleanString(t.endereco),
          tem_cad_unico: !!t.temCadUnico,
          documento_cad_unico: docToPersist,
          data_cadastro: cleanString(t.dataCadastro) || new Date().toISOString(),
        };
      });

      const { error } = await supabase.from('tutores').upsert(payload);
      if (error) errors.push(`Tutores: ${error.message}`);
      else counts.tutores = localTutores.length;
    }

    // 4. Usuários: Consulta IDs oficiais do Supabase public.users para validação de chaves estrangeiras
    // NUNCA faz upsert automático de usuários locais para evitar criar usuários fictícios ou desalinhar UUIDs
    let existingUserIds = new Set<string>();
    try {
      const { data: remoteUsers } = await supabase.from('users').select('id');
      if (remoteUsers && remoteUsers.length > 0) {
        existingUserIds = new Set(remoteUsers.map((u: any) => u.id));
        counts.users = remoteUsers.length;
      }
    } catch (e) {
      // Ignore
    }

    // 5. Animais: PROTEÇÃO ESTRITA — Nunca sobrescreve animais já existentes no Supabase (especialmente animals.condicao).
    // Apenas envia registros genuinamente inéditos que ainda não existam no banco oficial.
    const { data: remoteSol } = await supabase.from('solicitantes').select('id');
    const existingSolIds = new Set([
      ...localSol.map(s => s.id),
      ...(remoteSol || []).map((s: any) => s.id)
    ]);
    const { data: remoteTut } = await supabase.from('tutores').select('id');
    const existingTutorIds = new Set([
      ...localTutores.map(t => t.id),
      ...(remoteTut || []).map((t: any) => t.id)
    ]);
    const localAnimals: Animal[] = dbInstance.getAnimals() || [];
    let remoteAnimalIdSet = new Set<string>();

    if (localAnimals.length > 0) {
      const { data: remoteAnimalIds, error: remIdErr } = await supabase.from('animals').select('id');
      if (remIdErr) {
        errors.push(`Animais (consulta prévia): ${remIdErr.message}`);
      } else {
        remoteAnimalIdSet = new Set((remoteAnimalIds || []).map((r: any) => r.id));
        const newAnimalsOnly = localAnimals.filter(a => a.id && !remoteAnimalIdSet.has(a.id));
        if (newAnimalsOnly.length > 0) {
          const payload = newAnimalsOnly.map(a => mapAnimalToSupabase(a, existingUserIds, existingSolIds, existingTutorIds));
          const { error } = await supabase.from('animals').insert(payload);
          if (error) {
            errors.push(`Animais: ${error.message}`);
          } else {
            counts.animals = newAnimalsOnly.length;
            newAnimalsOnly.forEach(a => remoteAnimalIdSet.add(a.id));
          }
        }
      }
    }

    // 6. Ocupações de Baias (apenas ocupações inéditas para animais existentes no Supabase)
    const localOcc: KennelOccupation[] = dbInstance.getOccupations() || [];
    if (localOcc.length > 0) {
      const { data: remOccIds, error: remOccErr } = await supabase.from('kennel_occupations').select('id');
      if (!remOccErr) {
        const remoteOccSet = new Set((remOccIds || []).map((o: any) => o.id));
        const validOcc = localOcc.filter(o =>
          o.id &&
          !remoteOccSet.has(o.id) &&
          (remoteAnimalIdSet.has(o.animalId) || localAnimals.some(a => a.id === o.animalId))
        );
        if (validOcc.length > 0) {
          const payload = validOcc.map(mapOccupationToSupabase);
          const { error } = await supabase.from('kennel_occupations').insert(payload);
          if (error) errors.push(`Ocupações: ${error.message}`);
          else counts.occupations = validOcc.length;
        }
      }
    }

    // 7. Cirurgias (apenas agendamentos inéditos)
    const localCirurgias: AgendamentoCirurgia[] = dbInstance.getCirurgias() || [];
    if (localCirurgias.length > 0) {
      const { data: remSurgIds, error: remSurgErr } = await supabase.from('surgeries').select('id');
      if (!remSurgErr) {
        const remoteSurgSet = new Set((remSurgIds || []).map((s: any) => s.id));
        const validCirurgias = localCirurgias.filter(c =>
          c.id &&
          !remoteSurgSet.has(c.id) &&
          (remoteAnimalIdSet.has(c.animalId) || localAnimals.some(a => a.id === c.animalId))
        );
        if (validCirurgias.length > 0) {
          const payload = validCirurgias.map(c => mapSurgeryToSupabase(c, existingUserIds));
          const { error } = await supabase.from('surgeries').insert(payload);
          if (error) {
            console.warn('Aviso Cirurgias no Supabase:', error.message);
            errors.push(`Cirurgias: ${error.message}`);
          } else {
            counts.surgeries = validCirurgias.length;
          }
        }
      }
    }

    // 8. Prontuários Clínicos (apenas prontuários inéditos — nunca sobrescreve histórico oficial)
    const localRecords: ClinicalRecord[] = dbInstance.getRecords() || [];
    if (localRecords.length > 0) {
      const { data: remRecIds, error: remRecErr } = await supabase.from('clinical_records').select('id');
      if (!remRecErr) {
        const remoteRecSet = new Set((remRecIds || []).map((r: any) => r.id));
        const validRecords = localRecords.filter(r =>
          r.id &&
          !remoteRecSet.has(r.id) &&
          (remoteAnimalIdSet.has(r.animalId) || localAnimals.some(a => a.id === r.animalId))
        );
        if (validRecords.length > 0) {
          const payload = validRecords.map(r => mapRecordToSupabase(r, existingUserIds));
          const { error } = await supabase.from('clinical_records').insert(payload);
          if (error) {
            console.warn('Aviso Prontuários no Supabase:', error.message);
            errors.push(`Prontuários: ${error.message}`);
          } else {
            counts.records = validRecords.length;
          }
        }
      }
    }

    const now = new Date().toISOString();
    updateSyncState({
      status: errors.length === 0 ? 'success' : 'error',
      lastSyncAt: now,
      lastError: errors.length > 0 ? errors.join('; ') : null,
      counts,
    });

    return {
      success: errors.length === 0,
      counts,
      errors,
    };
  } catch (err: any) {
    const msg = err?.message || 'Erro inesperado na sincronização';
    errors.push(msg);
    updateSyncState({
      status: 'error',
      lastSyncAt: new Date().toISOString(),
      lastError: msg,
      counts,
    });
    return {
      success: false,
      counts,
      errors,
    };
  }
}

export type SyncModule = 'animals' | 'solicitantes' | 'tutores' | 'surgeries' | 'users' | 'kennels' | 'occupations' | 'configs' | 'clinical_records';

export interface PullOptions {
  modules?: SyncModule[];
  force?: boolean;
}

// Controle de Cache e Throttling no Frontend para Redução Drástica de Egress
const moduleCacheTimestamps: Partial<Record<SyncModule, number>> = {};
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos de cache em memória
let inFlightPullPromise: Promise<{
  success: boolean;
  syncedCounts: Partial<SyncStats['counts']>;
}> | null = null;

/**
 * Puxa dados do Supabase e mescla com o armazenamento local
 * Otimizado: seleciona apenas as colunas necessárias, exclui fotos pesadas em base64 da busca geral,
 * respeita cache de 5 minutos e reutiliza requisições em voo (in-flight deduplication).
 */
export async function pullFromSupabaseToLocal(
  dbInstance?: any,
  options?: PullOptions
): Promise<{
  success: boolean;
  syncedCounts: Partial<SyncStats['counts']>;
}> {
  // Deduplicação de requisições paralelas idênticas
  if (inFlightPullPromise && !options?.force) {
    return inFlightPullPromise;
  }

  const execPull = async () => {
    try {
      const now = Date.now();
      const isForce = !!options?.force;
      const requestedModules = options?.modules || [
        'configs',
        'solicitantes',
        'tutores',
        'animals',
        'surgeries',
        'users',
        'kennels',
        'occupations',
        'clinical_records'
      ];

      const shouldSync = (mod: SyncModule) => {
        if (!requestedModules.includes(mod)) return false;
        if (isForce) return true;
        const lastSync = moduleCacheTimestamps[mod] || 0;
        return (now - lastSync) > CACHE_TTL_MS;
      };

      const syncedCounts: Partial<SyncStats['counts']> = {};

      // 0. Configurações de Baias e Sistema (Centralizadas no banco de dados)
      if (shouldSync('configs')) {
        try {
          const { data: configRow } = await supabase
            .from('solicitantes')
            .select('observacoes, created_at')
            .eq('id', 'system-configs-v1')
            .maybeSingle();

          if (configRow?.observacoes) {
            const parsed = parseSystemConfigs(configRow.observacoes);
            if (parsed && Array.isArray(parsed.configs) && parsed.configs.length > 0) {
              const localVersionStored = localStorage.getItem('sisbem_kennel_configs_version');
              const localTimestampStored = localStorage.getItem('sisbem_kennel_configs_updated_at');
              const localVersion = localVersionStored ? parseInt(localVersionStored) : 0;
              const localTimestamp = localTimestampStored ? new Date(localTimestampStored).getTime() : 0;
              const remoteTimestamp = new Date(parsed.updatedAt).getTime();

              if (isForce || parsed.version >= localVersion || remoteTimestamp >= localTimestamp || !localStorage.getItem('sisbem_kennel_configs')) {
                localStorage.setItem('sisbem_kennel_configs', JSON.stringify(parsed.configs));
                localStorage.setItem('sisbem_kennel_configs_version', String(parsed.version));
                localStorage.setItem('sisbem_kennel_configs_updated_at', parsed.updatedAt);
                if (parsed.updatedBy) {
                  localStorage.setItem('sisbem_kennel_configs_updated_by', JSON.stringify(parsed.updatedBy));
                }
                syncLocalKennelsWithConfigs(parsed.configs);

                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('sisbem-settings-changed', {
                    detail: { ...parsed, source: 'supabase-pull' }
                  }));
                  window.dispatchEvent(new CustomEvent('sisbem-kennels-changed', {
                    detail: { source: 'supabase-pull' }
                  }));
                  window.dispatchEvent(new CustomEvent('sisbem-occupations-changed'));
                }
              }
            }
          }
          moduleCacheTimestamps.configs = now;
        } catch (e) {
          console.warn('Aviso ao puxar configurações de baias:', e);
        }
      }

      // 1. Solicitantes (apenas colunas necessárias, sem SELECT *)
      if (shouldSync('solicitantes')) {
        const { data: remSol } = await supabase
          .from('solicitantes')
          .select('id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email, observacoes');

        if (remSol && remSol.length > 0) {
          const localSol = (dbInstance && typeof dbInstance.getSolicitantes === 'function')
            ? dbInstance.getSolicitantes()
            : JSON.parse(localStorage.getItem('sisbem_solicitantes') || '[]');
          const map = new Map<string, Solicitante>();
          localSol.forEach((s: Solicitante) => {
            if (s.id !== 'system-configs-v1' && !s.id.startsWith('__sys_')) map.set(s.id, s);
          });
          remSol
            .filter((r: any) => r.id !== 'system-configs-v1' && !r.id.startsWith('__sys_'))
            .forEach((r: any) => map.set(r.id, mapSupabaseToSolicitante(r)));
          const merged = Array.from(map.values());
          localStorage.setItem('sisbem_solicitantes', JSON.stringify(merged));
          syncedCounts.solicitantes = merged.length;
        }
        moduleCacheTimestamps.solicitantes = now;
      }

      // 2. Tutores (apenas colunas necessárias, sem documento_cad_unico e sem SELECT *)
      if (shouldSync('tutores')) {
        const { data: remTutores } = await supabase
          .from('tutores')
          .select('id, nome_completo, cpf, telefone, endereco, tem_cad_unico, data_cadastro');

        if (remTutores && remTutores.length > 0) {
          const localTut = (dbInstance && typeof dbInstance.getTutores === 'function')
            ? dbInstance.getTutores()
            : JSON.parse(localStorage.getItem('sisbem_tutores') || '[]');
          const map = new Map<string, Tutor>();
          localTut.forEach((t: Tutor) => map.set(t.id, t));
          remTutores.forEach((r: any) => {
            const mapped = mapSupabaseToTutor(r);
            map.set(r.id, mapped);
          });
          const merged = Array.from(map.values());
          safeSetLocalTutores(merged);
          syncedCounts.tutores = merged.length;
        }
        moduleCacheTimestamps.tutores = now;
      }

      // 3. Animais (Cache local leve: ativos na fila/atendimento + 50 mais recentes, sem Base64 e sem manter registros antigos obsoletos)
      if (shouldSync('animals')) {
        const ANIMAL_CACHE_COLUMNS = 'id, nome, peso, idade, cor_pelagem, especie, raca, porte, sexo, castrado, microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, motivo, data_cadastro, usuario_responsavel_id, solicitante_id, tutor_id, condicao, resgate_samuvet, responsavel_samuvet, data_obito, causa_obito, data_soltura, local_soltura, data_adocao, adotante_nome, adotante_cpf, adotante_telefone, necessita_internacao, tipo_acomodacao_sugerida, justificativa_internacao, data_internacao';

        const [recentRes, activeQueueRes] = await Promise.all([
          supabase
            .from('animals')
            .select(ANIMAL_CACHE_COLUMNS)
            .order('data_cadastro', { ascending: false })
            .limit(50),
          supabase
            .from('animals')
            .select(ANIMAL_CACHE_COLUMNS)
            .in('condicao', ['Acolhido', 'Aguardando Atendimento', 'Em Atendimento'])
            .order('data_cadastro', { ascending: false })
            .limit(150),
        ]);

        const remRecent = recentRes.data;
        const animErr = recentRes.error;
        const remActive = activeQueueRes.data;
        const activeErr = activeQueueRes.error;

        if (!animErr && remRecent) {
          const mappedRecent = remRecent.map(mapSupabaseToAnimal);
          const mappedActive = (!activeErr && remActive) ? remActive.map(mapSupabaseToAnimal) : [];

          const animMap = new Map<string, Animal>();
          // Prioriza ativos da fila/atendimento no início do cache para garantir presença dentro do limite local
          mappedActive.forEach((a: Animal) => animMap.set(a.id, a));
          mappedRecent.forEach((a: Animal) => {
            if (!animMap.has(a.id)) {
              animMap.set(a.id, a);
            }
          });

          // Se a consulta da fila falhou parcialmente, remove ao menos registros locais antigos em fila que não vieram nos recentes
          if (activeErr) {
            const localAnimals: Animal[] = (dbInstance && typeof dbInstance.getAnimals === 'function')
              ? dbInstance.getAnimals()
              : JSON.parse(localStorage.getItem('sisbem_animals') || '[]');
            const recentIds = new Set(mappedRecent.map((a: Animal) => a.id));
            localAnimals.forEach((a: Animal) => {
              const isQueueState = a.condicao === AnimalCondicao.ACOLHIDO ||
                a.condicao === AnimalCondicao.AGUARDANDO_ATENDIMENTO ||
                a.condicao === AnimalCondicao.EM_ATENDIMENTO;
              if (!recentIds.has(a.id) && !isQueueState && !animMap.has(a.id)) {
                animMap.set(a.id, a);
              }
            });
          }

          const freshMerged = Array.from(animMap.values());
          safeSetLocalAnimals(freshMerged);
          syncedCounts.animals = freshMerged.length;

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sisbem-animals-changed', {
              detail: { source: 'supabase-pull', count: freshMerged.length }
            }));
          }
        }
        moduleCacheTimestamps.animals = now;
      }

      // 4. Cirurgias (apenas colunas necessárias, sem SELECT *)
      if (shouldSync('surgeries')) {
        const { data: remCirurgias } = await supabase
          .from('surgeries')
          .select('id, animal_id, data_agendada, horario, turno, tipo_cirurgia, status, prioridade, veterinario_responsavel_id, veterinario_responsavel_nome, observacoes_pre_operatorias, observacoes_pos_operatorias, receitas_pos_operatorias, data_realizacao, realizada_por_id, realizada_por_nome, motivo_cancelamento, data_cadastro, usuario_criador_id');

        if (remCirurgias && remCirurgias.length > 0) {
          const localCir = (dbInstance && typeof dbInstance.getCirurgias === 'function')
            ? dbInstance.getCirurgias()
            : JSON.parse(localStorage.getItem('sisbem_cirurgias') || '[]');
          const map = new Map<string, AgendamentoCirurgia>();
          localCir.forEach((c: AgendamentoCirurgia) => map.set(c.id, c));
          remCirurgias.forEach((r: any) => map.set(r.id, mapSupabaseToSurgery(r)));
          const merged = Array.from(map.values());
          localStorage.setItem('sisbem_cirurgias', JSON.stringify(merged));
          syncedCounts.surgeries = merged.length;
        }
        moduleCacheTimestamps.surgeries = now;
      }

      // 5. Usuários (apenas colunas públicas necessárias, sem campos de credenciais)
      if (shouldSync('users')) {
        const { data: remUsers } = await supabase
          .from('users')
          .select('id, uid, name, username, role, crmv, matricula, email');

        if (remUsers && remUsers.length > 0) {
          const localUsers = (dbInstance && typeof dbInstance.getUsers === 'function')
            ? (dbInstance.getUsers() || [])
            : JSON.parse(localStorage.getItem('sisbem_users') || '[]');
          const map = new Map<string, any>();
          localUsers.forEach((u: any) => map.set(u.id, u));
          remUsers.forEach((r: any) => {
            map.set(r.id, {
              id: r.id,
              uid: r.uid || r.id,
              name: r.name,
              username: r.username,
              role: r.role,
              crmv: r.crmv || undefined,
              matricula: r.matricula || undefined,
              email: r.email || undefined,
            });
          });
          const merged = Array.from(map.values());
          localStorage.setItem('sisbem_users', JSON.stringify(merged));
          syncedCounts.users = merged.length;
        }
        moduleCacheTimestamps.users = now;
      }

      // 6. Baias (Kennels) (apenas colunas necessárias, sem SELECT *)
      if (shouldSync('kennels')) {
        const { data: remKennels } = await supabase
          .from('kennels')
          .select('id, name, type, capacity');

        if (remKennels && remKennels.length > 0) {
          const raw = remKennels.map(mapSupabaseToKennel);
          const seen = new Set<string>();
          const merged: Kennel[] = [];
          for (const k of raw) {
            if (!k || !k.id || !k.name) continue;
            const key = `${(k.type || '').trim().toLowerCase()}::${k.name.trim().toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(k);
            }
          }
          localStorage.setItem('sisbem_raw_kennels', JSON.stringify(raw));
          localStorage.setItem('sisbem_kennels', JSON.stringify(merged));
          syncedCounts.kennels = merged.length;
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sisbem-kennels-changed', {
              detail: { source: 'supabase-pull', count: merged.length }
            }));
            window.dispatchEvent(new CustomEvent('sisbem-occupations-changed'));
          }
        }
        moduleCacheTimestamps.kennels = now;
      }

      // 7. Ocupações de Baias (com join em kennels e animals para garantir integridade e metadados)
      if (shouldSync('occupations')) {
        const { data: remOccs } = await supabase
          .from('kennel_occupations')
          .select('id, kennel_id, animal_id, entry_date, exit_date, vet_id, clinical_record_id, justification, kennels (id, name, type, capacity), animals (id, nome, especie, condicao, tem_tutor)');

        if (remOccs) {
          const localOccs = (dbInstance && typeof dbInstance.getOccupations === 'function')
            ? dbInstance.getOccupations()
            : JSON.parse(localStorage.getItem('sisbem_occupations') || '[]');
          const map = new Map<string, KennelOccupation>();
          localOccs.forEach((o: KennelOccupation) => map.set(o.id, o));
          remOccs.forEach((r: any) => map.set(r.id, mapRemoteOccupationWithKennel(r)));
          const merged = Array.from(map.values());
          localStorage.setItem('sisbem_occupations', JSON.stringify(merged));
          syncedCounts.occupations = merged.length;

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sisbem-occupations-changed', {
              detail: { source: 'supabase-pull', count: merged.length }
            }));
            window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));
          }
        }
        moduleCacheTimestamps.occupations = now;
      }

      // 8. Prontuários Clínicos (Histórico Permanente do SISBEM)
      if (shouldSync('clinical_records')) {
        const { data: remRecords } = await supabase
          .from('clinical_records')
          .select('*')
          .order('data_atendimento', { ascending: false })
          .limit(200);

        if (remRecords && remRecords.length > 0) {
          const localRecords = (dbInstance && typeof dbInstance.getRecords === 'function')
            ? dbInstance.getRecords()
            : JSON.parse(localStorage.getItem('sisbem_records') || '[]');
          const map = new Map<string, ClinicalRecord>();
          localRecords.forEach((r: ClinicalRecord) => map.set(r.id, r));

          remRecords.forEach((r: any) => {
            const mapped = mapSupabaseToRecord(r);
            const existing = map.get(r.id);
            if (existing) {
              map.set(r.id, {
                ...mapped,
                receitas: (existing.receitas && existing.receitas.length > 0) ? existing.receitas : mapped.receitas,
                encaminhamentos: (existing.encaminhamentos && existing.encaminhamentos.length > 0) ? existing.encaminhamentos : mapped.encaminhamentos,
                examesLaboratoriais: (existing.examesLaboratoriais && existing.examesLaboratoriais.length > 0) ? existing.examesLaboratoriais : mapped.examesLaboratoriais,
              });
            } else {
              map.set(r.id, mapped);
            }
          });

          const merged = Array.from(map.values());
          localStorage.setItem('sisbem_records', JSON.stringify(merged));
          syncedCounts.records = merged.length;

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sisbem-records-changed', {
              detail: { source: 'supabase-pull', count: merged.length }
            }));
          }
        }
        moduleCacheTimestamps.clinical_records = now;
      }

      return { success: true, syncedCounts };
    } catch (err) {
      console.warn('Erro ao puxar dados do Supabase:', err);
      return { success: false, syncedCounts: {} };
    } finally {
      inFlightPullPromise = null;
    }
  };

  inFlightPullPromise = execPull();
  return inFlightPullPromise;
}

/**
 * Carrega a foto de um animal sob demanda caso ainda não esteja em cache local.
 * Evita o download desnecessário de imagens em Base64 durante listagens e navegação comum.
 */
export async function ensureAnimalPhoto(animalId: string): Promise<string | null> {
  try {
    const localAnimals: Animal[] = JSON.parse(localStorage.getItem('sisbem_animals') || '[]');
    const existing = localAnimals.find(a => a.id === animalId);
    if (existing?.foto && !isBase64Photo(existing.foto)) return existing.foto;

    const { data, error } = await supabase
      .from('animals')
      .select('foto')
      .eq('id', animalId)
      .maybeSingle();

    if (!error && data?.foto) {
      // Se for URL do Supabase Storage / CDN (não Base64), pode salvar no cache local com segurança
      if (!isBase64Photo(data.foto) && existing) {
        existing.foto = data.foto;
        safeSetLocalAnimals(localAnimals);
      }
      // Se for foto em Base64 legada, retorna em memória para renderizar a tela, mas NUNCA grava Base64 no localStorage!
      return data.foto;
    }
  } catch (e) {
    console.warn('Erro ao carregar foto sob demanda:', e);
  }
  return null;
}

export function syncLocalKennelsWithConfigs(configs: KennelConfig[]) {
  try {
    const rawKennels: Kennel[] = JSON.parse(localStorage.getItem('sisbem_kennels') || '[]');
    const occupations: KennelOccupation[] = JSON.parse(localStorage.getItem('sisbem_occupations') || '[]');
    const activeOccKennelIds = new Set(occupations.filter(o => isOccupationActive(o)).map(o => o.kennelId));

    const newKennels: Kennel[] = [];

    configs.forEach(cfg => {
      const currentByType = rawKennels.filter(k => k.type === cfg.type);
      const byName = new Map<string, Kennel>();
      currentByType.forEach(k => {
        const key = k.name.trim().toLowerCase();
        if (!byName.has(key) || activeOccKennelIds.has(k.id)) {
          byName.set(key, k);
        }
      });

      for (let i = 1; i <= cfg.count; i++) {
        const expectedName = `${cfg.type} ${i.toString().padStart(2, '0')}`;
        const key = expectedName.toLowerCase();
        const existing = byName.get(key);

        if (existing) {
          newKennels.push({
            ...existing,
            name: expectedName,
            capacity: cfg.capacity
          });
        } else {
          newKennels.push({
            id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `k-${cfg.type.toLowerCase().replace(/[^a-z0-9]/g, '')}-${i}`,
            name: expectedName,
            type: cfg.type,
            capacity: cfg.capacity
          });
        }
      }
    });

    localStorage.setItem('sisbem_kennels', JSON.stringify(newKennels));
  } catch (e) {
    console.warn('Erro ao sincronizar baias locais com configs:', e);
  }
}

let realtimeChannel: any = null;
let realtimeInitialized = false;

/**
 * Inicializa a escuta em tempo real (Realtime Channel) do Supabase apenas para tabelas operacionais críticas.
 * Atualiza registros pontuais em memória sem disparar re-consultas totais do banco.
 * NÃO utiliza polling periódica nem re-consultas ao focar na janela.
 */
export function initRealtimeSync(onUpdate?: (table: string, payload: any) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  if (realtimeInitialized && realtimeChannel) return () => {};

  realtimeInitialized = true;

  try {
    realtimeChannel = supabase.channel('sisbem-realtime-channel')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'animals' },
        (payload: any) => {
          try {
            const localAnimals: Animal[] = JSON.parse(localStorage.getItem('sisbem_animals') || '[]');
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const mapped = mapSupabaseToAnimal(payload.new);
              const idx = localAnimals.findIndex(a => a.id === mapped.id);
              if (idx > -1) {
                // Preserva foto se payload não trouxe foto nova e se não for base64
                if (!mapped.foto && localAnimals[idx].foto) {
                  mapped.foto = localAnimals[idx].foto;
                }
                localAnimals[idx] = mapped;
              } else {
                localAnimals.unshift(mapped);
              }
              safeSetLocalAnimals(localAnimals);
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              if (deletedId) {
                const filtered = localAnimals.filter(a => a.id !== deletedId);
                safeSetLocalAnimals(filtered);
              }
            }

            window.dispatchEvent(new CustomEvent('sisbem-animals-changed', {
              detail: { type: payload.eventType, data: payload }
            }));

            if (onUpdate) onUpdate('animals', payload);
          } catch (e) {
            console.warn('Erro ao processar realtime de animais:', e);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'kennel_occupations' },
        (payload: any) => {
          try {
            const list: KennelOccupation[] = JSON.parse(localStorage.getItem('sisbem_occupations') || '[]');
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const mapped = mapSupabaseToOccupation(payload.new);
              const idx = list.findIndex(o => o.id === mapped.id);
              if (idx > -1) {
                const existing = list[idx] as any;
                list[idx] = {
                  ...mapped,
                  kennel: mapped.kennel || existing.kennel,
                  animal: mapped.animal || existing.animal,
                  animals: mapped.animals || existing.animals
                } as any;
              } else {
                list.push(mapped);
              }
              localStorage.setItem('sisbem_occupations', JSON.stringify(list));
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              if (deletedId) {
                localStorage.setItem('sisbem_occupations', JSON.stringify(list.filter(o => o.id !== deletedId)));
              }
            }

            window.dispatchEvent(new CustomEvent('sisbem-occupations-changed', {
              detail: { type: payload.eventType, data: payload }
            }));
            window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));

            if (onUpdate) onUpdate('kennel_occupations', payload);
          } catch (e) {
            console.warn('Erro ao processar realtime de ocupações de baias:', e);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'solicitantes', filter: 'id=eq.system-configs-v1' },
        (payload: any) => {
          try {
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const rawObs = payload.new?.observacoes;
              if (rawObs) {
                const parsed = parseSystemConfigs(rawObs);
                if (parsed && Array.isArray(parsed.configs) && parsed.configs.length > 0) {
                  const localVersionStored = localStorage.getItem('sisbem_kennel_configs_version');
                  const localTimestampStored = localStorage.getItem('sisbem_kennel_configs_updated_at');
                  const localVersion = localVersionStored ? parseInt(localVersionStored) : 0;
                  const localTimestamp = localTimestampStored ? new Date(localTimestampStored).getTime() : 0;
                  const remoteTimestamp = new Date(parsed.updatedAt).getTime();

                  if (parsed.version >= localVersion || remoteTimestamp >= localTimestamp) {
                    localStorage.setItem('sisbem_kennel_configs', JSON.stringify(parsed.configs));
                    localStorage.setItem('sisbem_kennel_configs_version', String(parsed.version));
                    localStorage.setItem('sisbem_kennel_configs_updated_at', parsed.updatedAt);
                    if (parsed.updatedBy) {
                      localStorage.setItem('sisbem_kennel_configs_updated_by', JSON.stringify(parsed.updatedBy));
                    }
                    syncLocalKennelsWithConfigs(parsed.configs);

                    window.dispatchEvent(new CustomEvent('sisbem-settings-changed', {
                      detail: { ...parsed, source: 'realtime' }
                    }));
                    window.dispatchEvent(new CustomEvent('sisbem-kennels-changed', {
                      detail: { source: 'realtime' }
                    }));
                    window.dispatchEvent(new CustomEvent('sisbem-occupations-changed'));
                  }
                }
              }
            }
            if (onUpdate) onUpdate('solicitantes_configs', payload);
          } catch (e) {
            console.warn('Erro ao processar realtime de configurações:', e);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'kennels' },
        (payload: any) => {
          try {
            const list: Kennel[] = JSON.parse(localStorage.getItem('sisbem_kennels') || '[]');
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const mapped = mapSupabaseToKennel(payload.new);
              const idx = list.findIndex(k => k.id === mapped.id);
              if (idx > -1) {
                list[idx] = mapped;
              } else {
                list.push(mapped);
              }
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              if (deletedId) {
                const filtered = list.filter(k => k.id !== deletedId);
                list.length = 0;
                list.push(...filtered);
              }
            }
            localStorage.setItem('sisbem_kennels', JSON.stringify(list));
            localStorage.setItem('sisbem_raw_kennels', JSON.stringify(list));

            window.dispatchEvent(new CustomEvent('sisbem-kennels-changed', {
              detail: { type: payload.eventType, source: 'realtime' }
            }));
            window.dispatchEvent(new CustomEvent('sisbem-occupations-changed'));

            if (onUpdate) onUpdate('kennels', payload);
          } catch (e) {
            console.warn('Erro ao processar realtime de baias:', e);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'surgeries' },
        (payload: any) => {
          try {
            const list: AgendamentoCirurgia[] = JSON.parse(localStorage.getItem('sisbem_cirurgias') || '[]');
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const mapped = mapSupabaseToSurgery(payload.new);
              const idx = list.findIndex(c => c.id === mapped.id);
              if (idx > -1) {
                list[idx] = mapped;
              } else {
                list.push(mapped);
              }
              localStorage.setItem('sisbem_cirurgias', JSON.stringify(list));
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              if (deletedId) {
                localStorage.setItem('sisbem_cirurgias', JSON.stringify(list.filter(c => c.id !== deletedId)));
              }
            }

            window.dispatchEvent(new CustomEvent('sisbem-surgeries-changed', {
              detail: { type: payload.eventType, data: payload }
            }));
            window.dispatchEvent(new CustomEvent('sisbem-animals-changed'));
            if (onUpdate) onUpdate('surgeries', payload);
          } catch (e) {
            console.warn('Erro ao processar realtime de cirurgias:', e);
          }
        }
      )
      .subscribe();
  } catch (err) {
    console.warn('Erro ao inicializar canal realtime Supabase:', err);
  }

  // Cleanup: cancela a assinatura realtime.
  return () => {
    if (realtimeChannel) {
      realtimeChannel.unsubscribe();
      realtimeChannel = null;
    }
    realtimeInitialized = false;
  };
}

let lastReconcileTimestamp = 0;
let isReconciling = false;

/**
 * Dispara reconciliação coordenada após reconexão ou retomada de foco.
 * Aplica cooldown de 30 segundos para evitar tempestade de consultas.
 */
export function triggerReconciliation(reason: string = 'manual') {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (reason !== 'manual' && now - lastReconcileTimestamp < 30000) {
    return;
  }
  if (isReconciling) return;
  isReconciling = true;
  lastReconcileTimestamp = now;

  // Notifica componentes e dashboards ativos sobre a necessidade de revalidação
  window.dispatchEvent(new CustomEvent('sisbem-reconcile', {
    detail: { reason, timestamp: now }
  }));

  pullFromSupabaseToLocal(undefined, { modules: ['configs', 'kennels'], force: false })
    .catch(() => {})
    .finally(() => {
      isReconciling = false;
    });
}

/**
 * Inicializa ouvintes de evento de reconexão de rede (window online) e
 * retomada de aba suspensa (document visibilitychange) com debounce e cooldown de 30s.
 */
export function initReconnectionListeners(): () => void {
  if (typeof window === 'undefined') return () => {};

  let debounceTimer: any = null;

  const handleOnline = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      triggerReconciliation('online');
    }, 1000);
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        triggerReconciliation('visibilitychange');
      }, 1000);
    }
  };

  window.addEventListener('online', handleOnline);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    window.removeEventListener('online', handleOnline);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}

