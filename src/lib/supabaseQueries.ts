import { supabase } from './supabase';
import { AnimalJoined, Solicitante, Tutor, AnimalCondicao, KennelOccupation, Kennel, ClinicalRecord, ClinicalRecordAddendum, Prescription, Referral, ExamFile, AnimalOriginDocument, AgendamentoCirurgia, CirurgiaJoined, CirurgiaStatus } from '../../types';
import { mapSupabaseToAnimal, mapSupabaseToTutor, mapSupabaseToSolicitante, mapSupabaseToRecord, mapSupabaseToSurgery } from './supabaseSync';
import { safeSetLocalAnimals, safeSetLocalTutores } from './safeStorage';
import { db } from '../../services/db';

/**
 * Regra OFICIAL do SISBEM para determinar se uma ocupação de baia é ATIVA.
 * Uma ocupação é ATIVA se:
 * - o objeto existe;
 * - exitDate / exit_date for nulo, indefinido, vazio ou a string literal 'null'/'undefined'.
 */
export function isOccupationActive(occ?: { exitDate?: string | null; exit_date?: string | null } | null): boolean {
  if (!occ) return false;
  const exitVal = (occ as any).exitDate !== undefined ? (occ as any).exitDate : (occ as any).exit_date;
  if (!exitVal) return true;
  const trimmed = String(exitVal).trim();
  return trimmed === '' || trimmed === 'null' || trimmed === 'undefined';
}

/**
 * Retorna a ocupação ATIVA OFICIAL de um animal a partir de uma lista de ocupações.
 * Em caso de múltiplos registros ativos (inconsistência histórica),
 * seleciona sempre a de data de entrada (entryDate) mais recente.
 */
export function getActiveOccupation<T extends { exitDate?: string | null; entryDate?: string | null; animalId?: string; kennelId?: string; exit_date?: string | null; entry_date?: string | null; animal_id?: string; kennel_id?: string }>(
  list: T[],
  animalId?: string
): T | undefined {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  const filtered = animalId ? list.filter(o => o && ((o as any).animalId === animalId || (o as any).animal_id === animalId)) : list;
  const activeList = filtered
    .filter(o => isOccupationActive(o))
    .sort((a, b) => {
      const entryA = (a as any).entryDate || (a as any).entry_date;
      const entryB = (b as any).entryDate || (b as any).entry_date;
      const timeA = entryA ? new Date(entryA).getTime() : 0;
      const timeB = entryB ? new Date(entryB).getTime() : 0;
      return timeB - timeA;
    });
  return activeList[0];
}

/**
 * Retorna todas as ocupações ATIVAS OFICIAIS de uma lista de ocupações,
 * garantindo que cada animal possua no máximo UMA ocupação ativa simultânea
 * (em caso de duplicidade residual, prioriza a de entryDate mais recente).
 */
export function getAllActiveOccupations<T extends { exitDate?: string | null; entryDate?: string | null; animalId?: string; kennelId?: string; exit_date?: string | null; entry_date?: string | null; animal_id?: string; kennel_id?: string }>(
  list: T[]
): T[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const byAnimal = new Map<string, T[]>();
  for (const occ of list) {
    const aid = (occ as any)?.animalId || (occ as any)?.animal_id;
    if (!occ || !aid || !isOccupationActive(occ)) continue;
    const existing = byAnimal.get(aid);
    if (existing) {
      existing.push(occ);
    } else {
      byAnimal.set(aid, [occ]);
    }
  }
  const result: T[] = [];
  for (const [_, occs] of byAnimal.entries()) {
    occs.sort((a, b) => {
      const entryA = (a as any).entryDate || (a as any).entry_date;
      const entryB = (b as any).entryDate || (b as any).entry_date;
      const timeA = entryA ? new Date(entryA).getTime() : 0;
      const timeB = entryB ? new Date(entryB).getTime() : 0;
      return timeB - timeA;
    });
    result.push(occs[0]);
  }
  return result;
}

/**
 * Mapeia uma linha da tabela kennel_occupations do Supabase com join em kennels e animals
 */
export function mapRemoteOccupationWithKennel(r: any): KennelOccupation & { kennel?: Kennel; animal?: any; animals?: any } {
  const kennelData: Kennel | undefined = r.kennels ? {
    id: r.kennels.id,
    name: r.kennels.name,
    type: r.kennels.type,
    capacity: Number(r.kennels.capacity) || 1
  } : undefined;

  const animalData = r.animals ? {
    id: r.animals.id || r.animal_id,
    nome: r.animals.nome,
    especie: r.animals.especie,
    condicao: r.animals.condicao,
    temTutor: !!r.animals.tem_tutor
  } : undefined;

  return {
    id: r.id,
    kennelId: r.kennel_id,
    animalId: r.animal_id,
    entryDate: r.entry_date,
    exitDate: r.exit_date || undefined,
    vetId: r.vet_id,
    clinicalRecordId: r.clinical_record_id || undefined,
    justification: r.justification || '',
    kennel: kennelData,
    animal: animalData,
    animals: animalData
  };
}

/**
 * Consulta estritamente as ocupações ATIVAS (exit_date IS NULL) no Supabase,
 * com join nas baias (kennels) e animais.
 * Utilizada para grade de baias, animais acomodados e movimentações.
 */
export async function fetchActiveOccupationsWithKennel(): Promise<Array<KennelOccupation & { kennel?: Kennel; animal?: any; animals?: any }>> {
  try {
    const { data: rows, error } = await supabase
      .from('kennel_occupations')
      .select('id, kennel_id, animal_id, entry_date, exit_date, vet_id, clinical_record_id, justification, kennels (id, name, type, capacity), animals (id, nome, especie, condicao, tem_tutor)')
      .is('exit_date', null)
      .order('entry_date', { ascending: false });

    if (error || !rows) {
      console.warn('fetchActiveOccupationsWithKennel aviso:', error?.message);
      return [];
    }

    return rows.map(mapRemoteOccupationWithKennel);
  } catch (err) {
    console.warn('Erro ao buscar ocupações ativas no Supabase:', err);
    return [];
  }
}

export interface FetchOccupationsHistoryParams {
  limit?: number;
  offset?: number;
}

export interface OccupationsHistoryResult {
  data: Array<KennelOccupation & { kennel?: Kennel; animal?: any; animals?: any }>;
  hasMore: boolean;
  totalCount: number;
}

/**
 * Consulta paginada do histórico geral de ocupações no Supabase.
 * Ordenado por entry_date do mais recente para o mais antigo.
 * Preserva 100% dos dados históricos no banco.
 */
export async function fetchOccupationsHistoryPaginated(
  params: FetchOccupationsHistoryParams = {}
): Promise<OccupationsHistoryResult> {
  const limit = params.limit ?? 25;
  const offset = params.offset ?? 0;
  const from = offset;
  const to = offset + limit - 1;

  try {
    const { data: rows, count, error } = await supabase
      .from('kennel_occupations')
      .select('id, kennel_id, animal_id, entry_date, exit_date, vet_id, clinical_record_id, justification, kennels (id, name, type, capacity), animals (id, nome, especie, condicao, tem_tutor)', { count: 'exact' })
      .order('entry_date', { ascending: false })
      .range(from, to);

    if (error || !rows) {
      console.warn('fetchOccupationsHistoryPaginated aviso:', error?.message);
      return { data: [], hasMore: false, totalCount: 0 };
    }

    const mapped = rows.map(mapRemoteOccupationWithKennel);
    const total = count ?? 0;
    const hasMore = (from + rows.length) < total;

    return {
      data: mapped,
      hasMore,
      totalCount: total
    };
  } catch (err) {
    console.warn('Erro ao buscar histórico paginado de ocupações:', err);
    return { data: [], hasMore: false, totalCount: 0 };
  }
}

/**
 * Consulta todas as ocupações registradas no Supabase com join nas baias (kennels) e animais.
 * Fonte canônica e oficial do sistema.
 */
export async function fetchAllOccupationsWithKennel(): Promise<Array<KennelOccupation & { kennel?: Kennel; animal?: any; animals?: any }>> {
  try {
    const { data: rows, error } = await supabase
      .from('kennel_occupations')
      .select('id, kennel_id, animal_id, entry_date, exit_date, vet_id, clinical_record_id, justification, kennels (id, name, type, capacity), animals (id, nome, especie, condicao, tem_tutor)')
      .order('entry_date', { ascending: false });

    if (error || !rows) {
      console.warn('fetchAllOccupationsWithKennel aviso:', error?.message);
      return [];
    }

    return rows.map(mapRemoteOccupationWithKennel);
  } catch (err) {
    console.warn('Erro ao buscar todas ocupações no Supabase:', err);
    return [];
  }
}

/**
 * Consulta todas as baias cadastradas no Supabase (incluindo registros com aliases/UUIDs históricos).
 */
export async function fetchAllKennelsFromSupabase(): Promise<Kennel[]> {
  try {
    const { data: rows, error } = await supabase
      .from('kennels')
      .select('id, name, type, capacity');
    if (error || !rows) return [];
    return rows.map(r => ({
      id: r.id,
      name: r.name,
      type: r.type,
      capacity: Number(r.capacity) || 1
    }));
  } catch {
    return [];
  }
}

/**
 * Constrói índice inteligente de resolução canônica de baias,
 * unificando UUIDs duplicados ou secundários de uma mesma baia (mesmo nome e setor).
 * Garante que qualquer ocupação referenciando uma baia seja mapeada para sua baia canônica.
 */
export function buildKennelCanonicalLookup(allKennels: Kennel[], extraKennels?: Array<Kennel | undefined>) {
  const aliasToCanonical = new Map<string, Kennel>();
  const canonicalKennels: Kennel[] = [];
  const nameTypeToCanonical = new Map<string, Kennel>();

  const list = [...allKennels, ...(extraKennels || []).filter(Boolean) as Kennel[]];

  for (const k of list) {
    if (!k || !k.id || !k.name) continue;
    const key = `${(k.type || '').trim().toLowerCase()}::${k.name.trim().toLowerCase()}`;
    let canonical = nameTypeToCanonical.get(key);
    if (!canonical) {
      canonical = k;
      nameTypeToCanonical.set(key, canonical);
      canonicalKennels.push(canonical);
    }
    aliasToCanonical.set(k.id, canonical);
  }

  return {
    aliasToCanonical,
    nameTypeToCanonical,
    canonicalKennels: canonicalKennels.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })),
    resolveKennel: (kennelId?: string, attachedKennel?: Kennel): Kennel | undefined => {
      if (kennelId && aliasToCanonical.has(kennelId)) {
        return aliasToCanonical.get(kennelId);
      }
      if (attachedKennel && attachedKennel.name) {
        const key = `${(attachedKennel.type || '').trim().toLowerCase()}::${attachedKennel.name.trim().toLowerCase()}`;
        if (nameTypeToCanonical.has(key)) {
          return nameTypeToCanonical.get(key);
        }
      }
      return attachedKennel;
    },
    isSameKennel: (idA?: string, idB?: string, attachedA?: Kennel, attachedB?: Kennel): boolean => {
      if (!idA && !idB) return false;
      if (idA && idB && idA === idB) return true;
      const canA = (idA && aliasToCanonical.get(idA)) || (attachedA?.name ? nameTypeToCanonical.get(`${(attachedA.type || '').trim().toLowerCase()}::${attachedA.name.trim().toLowerCase()}`) : undefined);
      const canB = (idB && aliasToCanonical.get(idB)) || (attachedB?.name ? nameTypeToCanonical.get(`${(attachedB.type || '').trim().toLowerCase()}::${attachedB.name.trim().toLowerCase()}`) : undefined);
      if (canA && canB && canA.id === canB.id) return true;
      if (canA && idB && canA.id === idB) return true;
      if (idA && canB && idA === canB.id) return true;
      if (canA && canB && canA.name.trim().toLowerCase() === canB.name.trim().toLowerCase() && canA.type === canB.type) return true;
      return false;
    }
  };
}

/**
 * Consulta o histórico completo de ocupações de um animal no Supabase
 * acompanhado dos dados da baia (kennels).
 */
export async function fetchOccupationsByAnimalId(animalId: string): Promise<Array<KennelOccupation & { kennel?: Kennel }>> {
  try {
    const { data: rows, error } = await supabase
      .from('kennel_occupations')
      .select('id, kennel_id, animal_id, entry_date, exit_date, vet_id, clinical_record_id, justification, kennels (id, name, type, capacity)')
      .eq('animal_id', animalId)
      .order('entry_date', { ascending: false });

    if (error || !rows) {
      console.warn('fetchOccupationsByAnimalId aviso:', error?.message);
      return [];
    }

    return rows.map(mapRemoteOccupationWithKennel);
  } catch (err) {
    console.warn('Erro ao buscar ocupações do animal no Supabase:', err);
    return [];
  }
}

/**
 * Consulta diretamente no Supabase a ocupação ATIVA REAL do animal com a baia relacionada.
 * Retorna null se o animal não estiver atualmente alocado em nenhuma baia.
 */
export async function fetchActiveOccupationByAnimalId(animalId: string): Promise<(KennelOccupation & { kennel?: Kennel }) | null> {
  try {
    const { data: rows, error } = await supabase
      .from('kennel_occupations')
      .select('id, kennel_id, animal_id, entry_date, exit_date, vet_id, clinical_record_id, justification, kennels (id, name, type, capacity)')
      .eq('animal_id', animalId)
      .is('exit_date', null)
      .order('entry_date', { ascending: false })
      .limit(5);

    if (error || !rows || rows.length === 0) return null;

    // Em caso de duplicidade no banco, a regra oficial prioriza a de maior entry_date (a primeira da ordenação desc)
    return mapRemoteOccupationWithKennel(rows[0]);
  } catch (err) {
    console.warn('Erro ao buscar ocupação ativa no Supabase:', err);
    return null;
  }
}

export interface PaginatedResult<T> {
  data: T[];
  totalCount: number;
  fromDatabase: boolean;
}

export interface FetchAnimalsParams {
  page: number;
  pageSize: number;
  search?: string;
  especie?: string;
  condicao?: string;
  origem?: string;
}

/**
 * Consulta de Animais com PAGINAÇÃO REAL NO BANCO (LIMIT/RANGE) e FILTROS NO POSTGREST.
 * Retorna estritamente os registros da página atual e a contagem total através de cabeçalhos.
 */
export async function fetchAnimalsPaginated(params: FetchAnimalsParams): Promise<PaginatedResult<AnimalJoined>> {
  const { page, pageSize, search, especie, condicao, origem } = params;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    let query = supabase
      .from('animals')
      .select(
        'id, nome, peso, idade, cor_pelagem, especie, raca, porte, sexo, castrado, microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, motivo, data_cadastro, condicao, tutor_id, solicitante_id, usuario_responsavel_id, necessita_internacao, tipo_acomodacao_sugerida, foto, tutores (id, nome_completo, cpf, telefone, endereco, tem_cad_unico, data_cadastro), solicitantes (id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email)',
        { count: 'exact' }
      );

    // 1. Filtro de Espécie diretamente no Supabase
    if (especie && especie !== 'TODOS') {
      query = query.eq('especie', especie);
    }

    // 2. Filtro de Condição Clínica / Acolhimento
    if (condicao && condicao !== 'TODOS') {
      query = query.eq('condicao', condicao);
    }

    // 3. Filtro de Origem (Com Tutor / Resgate)
    if (origem === 'EXTERNO') {
      query = query.eq('tem_tutor', true);
    } else if (origem === 'RESGATE') {
      query = query.eq('tem_tutor', false);
    }

    // 4. Busca por Texto diretamente no Supabase (Debounced ilike)
    if (search && search.trim()) {
      const s = search.trim();
      query = query.or(`nome.ilike.%${s}%,raca.ilike.%${s}%,numero_microchip.ilike.%${s}%`);
    }

    // 5. Ordenação e Range (Paginação no servidor PostgREST)
    const { data: rows, count, error } = await query
      .order('data_cadastro', { ascending: false })
      .range(from, to);

    if (error) {
      console.warn('Erro ao consultar animais no Supabase:', error.message);
      throw error;
    }

    const totalCount = count ?? (rows?.length || 0);

    // 6. Enriquecimento pontual (Join) APENAS para os registros da página atual
    const solicitantes = typeof window !== 'undefined' ? db.getSolicitantes() : [];
    const tutores = typeof window !== 'undefined' ? db.getTutores() : [];
    const users = typeof window !== 'undefined' ? db.getUsers() : [];
    const records = typeof window !== 'undefined' ? db.getRecords() : [];
    const logs = typeof window !== 'undefined' ? db.getStatusLogs() : [];
    const occupations = typeof window !== 'undefined' ? db.getOccupations() : [];
    const kennels = typeof window !== 'undefined' ? db.getKennels() : [];
    const cirurgias = typeof window !== 'undefined' ? db.getCirurgias() : [];

    const joinedList: AnimalJoined[] = (rows || []).map((row: any) => {
      const animal = mapSupabaseToAnimal(row);
      const currentOcc = getActiveOccupation(occupations, animal.id);
      const animalCirurgias = cirurgias.filter(c => c.animalId === animal.id);
      const tutorFromDb = row.tutores ? mapSupabaseToTutor(row.tutores) : undefined;
      const solFromDb = row.solicitantes ? mapSupabaseToSolicitante(row.solicitantes) : undefined;

      return {
        ...animal,
        solicitante: solFromDb || solicitantes.find(s => s.id === animal.solicitanteId),
        tutor: tutorFromDb || (animal.tutorId ? tutores.find(t => t.id === animal.tutorId) : undefined),
        usuarioResponsavel: users.find(u => u.id === animal.usuarioResponsavelId),
        historico: records.filter(r => r.animalId === animal.id && !r.inativo),
        statusLogs: logs.filter(l => l.animalId === animal.id),
        currentOccupation: currentOcc ? { ...currentOcc, kennel: currentOcc.kennel || kennels.find(k => k.id === currentOcc.kennelId) } : undefined,
        cirurgias: animalCirurgias
      };
    });

    // 7. Sincroniza em segundo plano os tutores e solicitantes recuperados para o cache local
    if (rows && rows.length > 0) {
      try {
        const localTutores = db.getTutores();
        const tutMap = new Map<string, Tutor>();
        localTutores.forEach(t => tutMap.set(t.id, t));
        let tutUpdated = false;
        rows.forEach((r: any) => {
          if (r.tutores && r.tutores.id && !tutMap.has(r.tutores.id)) {
            tutMap.set(r.tutores.id, mapSupabaseToTutor(r.tutores));
            tutUpdated = true;
          }
        });
        if (tutUpdated) {
          safeSetLocalTutores(Array.from(tutMap.values()));
        }
      } catch (e) {}

      try {
        const localSols = db.getSolicitantes();
        const solMap = new Map<string, Solicitante>();
        localSols.forEach(s => solMap.set(s.id, s));
        let solUpdated = false;
        rows.forEach((r: any) => {
          if (r.solicitantes && r.solicitantes.id && !solMap.has(r.solicitantes.id)) {
            solMap.set(r.solicitantes.id, mapSupabaseToSolicitante(r.solicitantes));
            solUpdated = true;
          }
        });
        if (solUpdated) {
          localStorage.setItem('sisbem_solicitantes', JSON.stringify(Array.from(solMap.values())));
        }
      } catch (e) {}
    }

    return {
      data: joinedList,
      totalCount,
      fromDatabase: true
    };
  } catch (e) {
    // Fallback gracioso offline caso o Supabase não responda
    console.warn('Fallback para cache local em fetchAnimalsPaginated:', e);
    const localAll = db.getAnimalsJoined();
    
    const filtered = localAll.filter(a => {
      const matchEspecie = !especie || especie === 'TODOS' || a.especie === especie;
      const matchCondicao = !condicao || condicao === 'TODOS' || a.condicao === condicao;
      const matchOrigem = !origem || origem === 'TODOS' || (origem === 'EXTERNO' ? a.temTutor : !a.temTutor);
      const s = search ? search.toLowerCase().trim() : '';
      const matchSearch = !s || a.nome.toLowerCase().includes(s) || a.raca.toLowerCase().includes(s) || (a.numeroMicrochip && a.numeroMicrochip.toLowerCase().includes(s));
      return matchEspecie && matchCondicao && matchOrigem && matchSearch;
    });

    const pageData = filtered.slice(from, from + pageSize);
    return {
      data: pageData,
      totalCount: filtered.length,
      fromDatabase: false
    };
  }
}

export interface FetchTutoresParams {
  page: number;
  pageSize: number;
  search?: string;
}

/**
 * Consulta de Tutores com PAGINAÇÃO REAL NO BANCO e FILTRO ILIKE
 */
export async function fetchTutoresPaginated(params: FetchTutoresParams): Promise<PaginatedResult<Tutor & { animalCount: number }>> {
  const { page, pageSize, search } = params;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    let query = supabase
      .from('tutores')
      .select('id, nome_completo, cpf, telefone, endereco, tem_cad_unico, data_cadastro', { count: 'exact' });

    if (search && search.trim()) {
      const s = search.trim();
      query = query.or(`nome_completo.ilike.%${s}%,cpf.ilike.%${s}%`);
    }

    const { data: rows, count, error } = await query
      .order('nome_completo', { ascending: true })
      .range(from, to);

    if (error) throw error;

    const animals = db.getAnimals();
    const mapped = (rows || []).map((row: any) => {
      const t = mapSupabaseToTutor(row);
      return {
        ...t,
        animalCount: animals.filter(a => a.tutorId === t.id).length
      };
    });

    return {
      data: mapped,
      totalCount: count ?? mapped.length,
      fromDatabase: true
    };
  } catch (e) {
    console.warn('Fallback para cache local em fetchTutoresPaginated:', e);
    const local = db.getTutores();
    const animals = db.getAnimals();
    const s = search ? search.toLowerCase().trim() : '';
    const filtered = local.filter(t => !s || t.nomeCompleto.toLowerCase().includes(s) || t.cpf.includes(s));
    const paginated = filtered.slice(from, from + pageSize).map(t => ({
      ...t,
      animalCount: animals.filter(a => a.tutorId === t.id).length
    }));

    return {
      data: paginated,
      totalCount: filtered.length,
      fromDatabase: false
    };
  }
}

export interface FetchSolicitantesParams {
  page: number;
  pageSize: number;
  search?: string;
  tipo?: string;
}

/**
 * Consulta de Solicitantes com PAGINAÇÃO REAL NO BANCO e FILTRO ILIKE
 */
export async function fetchSolicitantesPaginated(params: FetchSolicitantesParams): Promise<PaginatedResult<Solicitante & { rescueCount: number }>> {
  const { page, pageSize, search, tipo } = params;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    let query = supabase
      .from('solicitantes')
      .select('id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email, observacoes', { count: 'exact' })
      .neq('id', 'system-configs-v1');

    if (tipo && tipo !== 'ALL') {
      if (tipo === 'ONG') {
        query = query.eq('tipo', 'ONG');
      } else if (tipo === 'CIDADAO') {
        query = query.eq('tipo', 'CIDADAO');
      } else if (tipo === 'ORGAO_PUBLICO') {
        query = query.eq('tipo', 'ORGAO_PUBLICO');
      }
    }

    if (search && search.trim()) {
      const s = search.trim();
      query = query.or(`nome_completo.ilike.%${s}%,cpf.ilike.%${s}%,codigo_ong.ilike.%${s}%,responsavel.ilike.%${s}%`);
    }

    const { data: rows, count, error } = await query
      .order('nome_completo', { ascending: true })
      .range(from, to);

    if (error) throw error;

    const animals = db.getAnimals();
    const mapped = (rows || []).map((row: any) => {
      const s = mapSupabaseToSolicitante(row);
      return {
        ...s,
        rescueCount: animals.filter(a => a.solicitanteId === s.id).length
      };
    });

    return {
      data: mapped,
      totalCount: count ?? mapped.length,
      fromDatabase: true
    };
  } catch (e) {
    console.warn('Fallback para cache local em fetchSolicitantesPaginated:', e);
    const local = db.getSolicitantes();
    const animals = db.getAnimals();
    const s = search ? search.toLowerCase().trim() : '';
    const filtered = local.filter(item => {
      if (tipo === 'ONG' && item.tipo !== 'ONG' && !item.codigoOng) return false;
      if (tipo === 'CIDADAO' && item.tipo !== 'CIDADAO' && (item.tipo || item.codigoOng)) return false;
      if (tipo === 'ORGAO_PUBLICO' && item.tipo !== 'ORGAO_PUBLICO') return false;
      if (!s) return true;
      return item.nomeCompleto.toLowerCase().includes(s) || item.cpf.includes(s) || (item.codigoOng && item.codigoOng.toLowerCase().includes(s));
    });

    const paginated = filtered.slice(from, from + pageSize).map(item => ({
      ...item,
      rescueCount: animals.filter(a => a.solicitanteId === item.id).length
    }));

    return {
      data: paginated,
      totalCount: filtered.length,
      fromDatabase: false
    };
  }
}

/**
 * Consulta todos os prontuários clínicos do animal diretamente no Supabase (Fonte Canônica)
 * vinculando prescrições/receituários, encaminhamentos e laudos laboratoriais.
 * Mescla com segurança com o cache local para não perder nenhum dado e atualiza o armazenamento offline.
 */
export async function fetchClinicalRecordsByAnimalId(animalId: string): Promise<ClinicalRecord[]> {
  try {
    // 1. Busca os registros clínicos do animal no Supabase
    const { data: recordRows, error: recErr } = await supabase
      .from('clinical_records')
      .select('*')
      .eq('animal_id', animalId)
      .order('data_atendimento', { ascending: false });

    // 2. Busca as prescrições do animal no Supabase
    const { data: prescRows } = await supabase
      .from('prescriptions')
      .select('*')
      .eq('animal_id', animalId)
      .order('created_at', { ascending: false });

    // 3. Busca encaminhamentos do animal no Supabase
    const { data: refRows } = await supabase
      .from('referrals')
      .select('*')
      .eq('animal_id', animalId)
      .order('created_at', { ascending: false });

    const recordIds = (recordRows || []).map(r => r.id);
    let examRows: any[] = [];
    if (recordIds.length > 0) {
      try {
        const { data: exams } = await supabase
          .from('exam_files')
          .select('*')
          .in('prontuario_id', recordIds);
        if (exams) examRows = exams;
      } catch (_) {}
    }

    // 4. Busca complementos clínicos (adendos) do animal
    let fetchedAddenda: ClinicalRecordAddendum[] = [];
    try {
      let token = typeof localStorage !== 'undefined' ? localStorage.getItem('sisbem_auth_token') : null;
      if (!token && typeof localStorage !== 'undefined') {
        try {
          const { getAuthToken } = await import('./attendanceService');
          token = await getAuthToken();
        } catch (_) {}
      }
      if (token) {
        const res = await fetch(`/api/attendance/animal/${animalId}/addenda`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const apiRes = await res.json();
          if (apiRes.success && Array.isArray(apiRes.addenda)) {
            fetchedAddenda = apiRes.addenda;
          }
        }
      }
    } catch (_) {}

    // Mescla com adendos salvos localmente
    const localAddenda = typeof window !== 'undefined' ? db.getAddenda() : [];
    const addendaMap = new Map<string, ClinicalRecordAddendum>();
    fetchedAddenda.forEach(a => addendaMap.set(a.id, a));
    localAddenda.forEach(la => {
      if (recordIds.includes(la.prontuarioId) || la.animalId === animalId) {
        if (!addendaMap.has(la.id)) {
          addendaMap.set(la.id, la);
        }
      }
    });
    const allAnimalAddenda = Array.from(addendaMap.values())
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    // 5. Mapeia registros do Supabase
    const remoteRecords: ClinicalRecord[] = (recordRows || []).map(row => {
      const recPrescriptions: Prescription[] = (prescRows || [])
        .filter(p => {
          if (p.prontuario_id && p.prontuario_id === row.id) return true;
          if (!p.prontuario_id && recordRows?.length === 1) return true;
          if (p.data_emissao && row.data_atendimento) {
            const diff = Math.abs(new Date(p.data_emissao).getTime() - new Date(row.data_atendimento).getTime());
            if (diff < 12 * 60 * 60 * 1000) return true;
          }
          return false;
        })
        .map(p => ({
          id: p.id,
          medicamento: p.medicamento,
          dosagem: p.dosagem,
          via: p.via,
          frequencia: p.frequencia,
          duracao: p.duracao,
          observacoes: p.observacoes || '',
          animalId: p.animal_id,
          prontuarioId: p.prontuario_id || row.id,
          veterinarioId: p.veterinario_id,
          dataEmissao: p.data_emissao
        }));

      const recReferrals: Referral[] = (refRows || [])
        .filter(rf => {
          if (rf.prontuario_id && rf.prontuario_id === row.id) return true;
          if (rf.local_sugerido && rf.local_sugerido.includes(`[PRONTUARIO:${row.id}]`)) return true;
          if (!rf.prontuario_id && recordRows?.length === 1) return true;
          if (rf.data_emissao && row.data_atendimento) {
            const diff = Math.abs(new Date(rf.data_emissao).getTime() - new Date(row.data_atendimento).getTime());
            if (diff < 12 * 60 * 60 * 1000) return true;
          }
          return false;
        })
        .map(rf => {
          const cleanLocal = (rf.local_sugerido || '').replace(/\s*\[PRONTUARIO:[^\]]+\]\s*/g, '').trim();
          return {
            id: rf.id,
            animalId: rf.animal_id,
            veterinarioId: rf.veterinario_id,
            especialidade: rf.especialidade,
            motivo: rf.motivo,
            localSugerido: cleanLocal,
            urgencia: rf.urgencia as any,
            dataEmissao: rf.data_emissao
          };
        });

      const recExams: ExamFile[] = examRows
        .filter(e => e.prontuario_id === row.id)
        .map(e => ({
          id: e.id,
          prontuarioId: e.prontuario_id,
          nomeExame: e.nome_exame,
          arquivo: e.arquivo,
          dataAnexo: e.data_anexo
        }));

      const recAddenda = allAnimalAddenda.filter(a => a.prontuarioId === row.id);

      const base = mapSupabaseToRecord(row);
      return {
        ...base,
        receitas: recPrescriptions,
        encaminhamentos: recReferrals,
        examesLaboratoriais: recExams,
        adendos: recAddenda
      };
    });

    // 6. Mescla de forma segura com o cache local (sem apagar nem substituir registros existentes)
    const localRecords = typeof window !== 'undefined' ? db.getRecords().filter(r => r.animalId === animalId) : [];
    const recordsMap = new Map<string, ClinicalRecord>();

    // Primeiro insere os remotos
    remoteRecords.forEach(r => recordsMap.set(r.id, r));

    // Mescla com locais preservando receitas/encaminhamentos caso local tenha dados mais ricos
    localRecords.forEach(lr => {
      const existing = recordsMap.get(lr.id);
      if (!existing) {
        const localRecAddenda = allAnimalAddenda.filter(a => a.prontuarioId === lr.id);
        recordsMap.set(lr.id, {
          ...lr,
          adendos: localRecAddenda
        });
      } else {
        const mergedReceitas = (existing.receitas && existing.receitas.length > 0) ? existing.receitas : (lr.receitas || []);
        const mergedEnc = (existing.encaminhamentos && existing.encaminhamentos.length > 0) ? existing.encaminhamentos : (lr.encaminhamentos || []);
        const mergedExams = (existing.examesLaboratoriais && existing.examesLaboratoriais.length > 0) ? existing.examesLaboratoriais : (lr.examesLaboratoriais || []);
        const mergedAddenda = (existing.adendos && existing.adendos.length > 0) ? existing.adendos : (lr.adendos || []);
        recordsMap.set(lr.id, {
          ...lr,
          ...existing,
          receitas: mergedReceitas,
          encaminhamentos: mergedEnc,
          examesLaboratoriais: mergedExams,
          adendos: mergedAddenda
        });
      }
    });

    const finalRecords = Array.from(recordsMap.values())
      .filter(r => !r.inativo)
      .sort((a, b) => new Date(b.dataAtendimento).getTime() - new Date(a.dataAtendimento).getTime());

    // Atualiza pontualmente o cache local de records deste animal
    if (typeof window !== 'undefined') {
      try {
        const allLocal = db.getRecords();
        const otherRecords = allLocal.filter(r => r.animalId !== animalId);
        const newAllRecords = [...otherRecords, ...finalRecords];
        localStorage.setItem('sisbem_records', JSON.stringify(newAllRecords));
      } catch (_) {}
    }

    return finalRecords;
  } catch (err) {
    console.warn('Erro ao consultar prontuários no Supabase:', err);
    return typeof window !== 'undefined' ? db.getRecords().filter(r => r.animalId === animalId && !r.inativo) : [];
  }
}

/**
 * Busca os dados de um animal específico diretamente no Supabase por ID com relacionamentos.
 * Usado para abrir a ficha completa e carregar dados na edição mesmo que o animal não esteja no cache local recente.
 */
export async function fetchAnimalById(id: string): Promise<AnimalJoined | null> {
  try {
    const { data: row, error } = await supabase
      .from('animals')
      .select(`
        id, nome, peso, idade, cor_pelagem, especie, raca, porte, sexo, castrado, microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, motivo, data_cadastro, condicao, tutor_id, solicitante_id, usuario_responsavel_id, necessita_internacao, tipo_acomodacao_sugerida, justificativa_internacao, data_internacao, foto, data_obito, causa_obito, data_soltura, local_soltura, data_adocao, adotante_nome, adotante_cpf, adotante_telefone, resgate_samuvet, responsavel_samuvet,
        tutores (id, nome_completo, cpf, telefone, endereco, tem_cad_unico, data_cadastro),
        solicitantes (id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email)
      `)
      .eq('id', id)
      .maybeSingle();

    if (error || !row) return null;

    const animal = mapSupabaseToAnimal(row);
    const solicitantes = typeof window !== 'undefined' ? db.getSolicitantes() : [];
    const tutores = typeof window !== 'undefined' ? db.getTutores() : [];
    const users = typeof window !== 'undefined' ? db.getUsers() : [];
    const logs = typeof window !== 'undefined' ? db.getStatusLogs() : [];
    const kennels = typeof window !== 'undefined' ? db.getKennels() : [];
    const cirurgias = typeof window !== 'undefined' ? db.getCirurgias() : [];

    let tutorData = row.tutores ? mapSupabaseToTutor(row.tutores) : undefined;
    if (!tutorData && animal.tutorId) {
      try {
        const { data: remoteTut } = await supabase
          .from('tutores')
          .select('id, nome_completo, cpf, telefone, endereco, tem_cad_unico, data_cadastro')
          .eq('id', animal.tutorId)
          .maybeSingle();
        if (remoteTut) {
          tutorData = mapSupabaseToTutor(remoteTut);
        }
      } catch (tErr) {
        console.warn('Erro ao buscar tutor de contingência no Supabase:', tErr);
      }
    }
    if (!tutorData && animal.tutorId) {
      tutorData = tutores.find(t => t.id === animal.tutorId);
    }

    let solicitanteData = row.solicitantes ? mapSupabaseToSolicitante(row.solicitantes) : undefined;
    if (!solicitanteData && animal.solicitanteId) {
      try {
        const { data: remoteSol } = await supabase
          .from('solicitantes')
          .select('id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email')
          .eq('id', animal.solicitanteId)
          .maybeSingle();
        if (remoteSol) {
          solicitanteData = mapSupabaseToSolicitante(remoteSol);
        }
      } catch (sErr) {
        console.warn('Erro ao buscar solicitante de contingência no Supabase:', sErr);
      }
    }
    if (!solicitanteData && animal.solicitanteId) {
      solicitanteData = solicitantes.find(s => s.id === animal.solicitanteId);
    }

    // Sincroniza pontualmente o cache local deste animal e tutor para que qualquer tela reflita imediatamente
    if (typeof window !== 'undefined') {
      try {
        if (tutorData) {
          const localTutores = db.getTutores();
          const tutMap = new Map<string, Tutor>();
          localTutores.forEach(t => tutMap.set(t.id, t));
          tutMap.set(tutorData.id, tutorData);
          safeSetLocalTutores(Array.from(tutMap.values()));
        }
        if (solicitanteData) {
          const localSols = db.getSolicitantes();
          const solMap = new Map<string, Solicitante>();
          localSols.forEach(s => solMap.set(s.id, s));
          solMap.set(solicitanteData.id, solicitanteData);
          localStorage.setItem('sisbem_solicitantes', JSON.stringify(Array.from(solMap.values())));
        }
        const localAnimals = db.getAnimals().filter(a => a.id !== animal.id);
        safeSetLocalAnimals([animal, ...localAnimals]);
      } catch (e) {}
    }

    // 1. Busca prontuários clínicos completos no Supabase (Fonte Canônica Oficial)
    const animalRecords = await fetchClinicalRecordsByAnimalId(id);

    // 2. Busca ocupações do animal diretamente no Supabase (fonte oficial)
    const remoteOccs = await fetchOccupationsByAnimalId(id);
    const activeOcc = getActiveOccupation(remoteOccs) || (typeof window !== 'undefined' ? getActiveOccupation(db.getOccupations(), animal.id) : undefined);

    // 3. Se obteve dados do Supabase, sincroniza pontualmente o cache local deste animal
    if (typeof window !== 'undefined' && remoteOccs && remoteOccs.length > 0) {
      try {
        const localOccs: KennelOccupation[] = JSON.parse(localStorage.getItem('sisbem_occupations') || '[]');
        const map = new Map<string, KennelOccupation>();
        localOccs.forEach(o => map.set(o.id, o));
        remoteOccs.forEach(r => map.set(r.id, r));
        localStorage.setItem('sisbem_occupations', JSON.stringify(Array.from(map.values())));
      } catch (e) {}
    }

    // 4. Busca cirurgias deste animal diretamente no Supabase (fonte oficial) e mescla com cache local
    const cirurgiasMap = new Map<string, AgendamentoCirurgia>();
    cirurgias.filter(c => c.animalId === animal.id).forEach(c => cirurgiasMap.set(c.id, c));
    try {
      const { data: remSurgs } = await supabase
        .from('surgeries')
        .select('id, animal_id, data_agendada, horario, turno, tipo_cirurgia, status, prioridade, veterinario_responsavel_id, veterinario_responsavel_nome, observacoes_pre_operatorias, observacoes_pos_operatorias, receitas_pos_operatorias, data_realizacao, realizada_por_id, realizada_por_nome, motivo_cancelamento, data_cadastro, usuario_criador_id')
        .eq('animal_id', animal.id);

      if (remSurgs && remSurgs.length > 0) {
        remSurgs.forEach((r: any) => cirurgiasMap.set(r.id, mapSupabaseToSurgery(r)));
        if (typeof window !== 'undefined') {
          try {
            const allLocalCir: AgendamentoCirurgia[] = JSON.parse(localStorage.getItem('sisbem_cirurgias') || '[]');
            const fullMap = new Map<string, AgendamentoCirurgia>();
            allLocalCir.forEach(c => fullMap.set(c.id, c));
            remSurgs.forEach((r: any) => fullMap.set(r.id, mapSupabaseToSurgery(r)));
            localStorage.setItem('sisbem_cirurgias', JSON.stringify(Array.from(fullMap.values())));
          } catch (_) {}
        }
      }
    } catch (surgErr) {
      console.warn('Aviso ao consultar cirurgias do animal no Supabase:', surgErr);
    }

    const animalCirurgias = Array.from(cirurgiasMap.values()).sort(
      (a, b) => new Date(b.dataAgendada).getTime() - new Date(a.dataAgendada).getTime()
    );
    const activeCirurgia = animalCirurgias.find(
      c => c.status === CirurgiaStatus.AGENDADA || c.status === CirurgiaStatus.EM_PREPARO
    );

    // 5. Resolve a baia da ocupação ativa (prioriza o join do Supabase, fallback para db.getKennels())
    const resolvedKennel = activeOcc?.kennel || (activeOcc ? kennels.find(k => k.id === activeOcc.kennelId) : undefined);

    return {
      ...animal,
      solicitante: solicitanteData,
      tutor: tutorData,
      usuarioResponsavel: users.find(u => u.id === animal.usuarioResponsavelId),
      historico: animalRecords,
      statusLogs: logs.filter(l => l.animalId === animal.id),
      currentOccupation: activeOcc ? { ...activeOcc, kennel: resolvedKennel } : undefined,
      cirurgias: animalCirurgias,
      agendamentoCastracaoAtivo: activeCirurgia
    };
  } catch (err) {
    console.warn('Erro ao buscar animal por id no Supabase:', err);
    return null;
  }
}

/**
 * Consulta um tutor diretamente no Supabase com seus animais vinculados.
 */
export async function fetchTutorById(id: string): Promise<{ tutor: Tutor; animals: AnimalJoined[] } | null> {
  try {
    const { data: row, error } = await supabase
      .from('tutores')
      .select('id, nome_completo, cpf, telefone, endereco, tem_cad_unico, data_cadastro')
      .eq('id', id)
      .maybeSingle();

    if (error || !row) return null;

    const tutor = mapSupabaseToTutor(row);

    const { data: animalRows } = await supabase
      .from('animals')
      .select('id, nome, peso, idade, cor_pelagem, especie, raca, porte, sexo, castrado, microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, motivo, data_cadastro, condicao, tutor_id, solicitante_id, usuario_responsavel_id, necessita_internacao, tipo_acomodacao_sugerida, foto')
      .eq('tutor_id', id)
      .order('data_cadastro', { ascending: false });

    const animals: AnimalJoined[] = (animalRows || []).map((r: any) => ({
      ...mapSupabaseToAnimal(r),
      tutor
    }));

    try {
      const localTutores = db.getTutores();
      const map = new Map<string, Tutor>();
      localTutores.forEach(t => map.set(t.id, t));
      map.set(tutor.id, tutor);
      safeSetLocalTutores(Array.from(map.values()));
    } catch (e) {}

    return { tutor, animals };
  } catch (err) {
    console.warn('Erro ao buscar tutor por id no Supabase:', err);
    return null;
  }
}

/**
 * Consulta sob demanda estritamente o documento CadÚnico de um tutor específico no Supabase.
 * Usado exclusivamente quando o usuário solicita a visualização ou download do comprovante no perfil do tutor.
 */
export async function fetchTutorDocumentById(id: string): Promise<string | null> {
  try {
    const { data: row, error } = await supabase
      .from('tutores')
      .select('documento_cad_unico')
      .eq('id', id)
      .maybeSingle();

    if (error || !row) return null;
    return row.documento_cad_unico || null;
  } catch (err) {
    console.warn('Erro ao buscar documento CadÚnico sob demanda:', err);
    return null;
  }
}

/**
 * Consulta um solicitante diretamente no Supabase com seus animais vinculados.
 */
export async function fetchSolicitanteById(id: string): Promise<{ solicitante: Solicitante; animals: AnimalJoined[] } | null> {
  try {
    const { data: row, error } = await supabase
      .from('solicitantes')
      .select('id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email, observacoes, data_cadastro')
      .eq('id', id)
      .maybeSingle();

    if (error || !row) return null;

    const solicitante = mapSupabaseToSolicitante(row);

    const { data: animalRows } = await supabase
      .from('animals')
      .select('id, nome, peso, idade, cor_pelagem, especie, raca, porte, sexo, castrado, microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, motivo, data_cadastro, condicao, tutor_id, solicitante_id, usuario_responsavel_id, necessita_internacao, tipo_acomodacao_sugerida, foto')
      .eq('solicitante_id', id)
      .order('data_cadastro', { ascending: false });

    const animals: AnimalJoined[] = (animalRows || []).map((r: any) => ({
      ...mapSupabaseToAnimal(r),
      solicitante
    }));

    try {
      const localSols = db.getSolicitantes();
      const map = new Map<string, Solicitante>();
      localSols.forEach(s => map.set(s.id, s));
      map.set(solicitante.id, solicitante);
      localStorage.setItem('sisbem_solicitantes', JSON.stringify(Array.from(map.values())));
    } catch (e) {}

    return { solicitante, animals };
  } catch (err) {
    console.warn('Erro ao buscar solicitante por id no Supabase:', err);
    return null;
  }
}

/**
 * Interface dos animais que aguardam vaga/alocação na fila de acomodação.
 */
export interface WaitingAccommodationAnimal {
  id: string;
  nome: string;
  especie: string;
  raca?: string;
  condicao: AnimalCondicao;
  dataCadastro: string;
  temTutor: boolean;
  tutorId?: string;
  solicitanteId?: string;
  necessitaInternacao: boolean;
  tipoAcomodacaoSugerida?: string;
  justificativaInternacao?: string;
  localResgate?: string;
  tutor?: {
    id?: string;
    nomeCompleto: string;
  };
  solicitante?: {
    id?: string;
    nomeCompleto: string;
  };
  historico?: ClinicalRecord[];
}

/**
 * Consulta diretamente no Supabase a lista oficial de animais que estão aguardando acomodação.
 * Regra:
 * 1. Condição: 'Em Tratamento' OU 'Disponível para Adoção' OU necessita_internacao = true
 * 2. Condições excluídas: 'Em Atendimento', 'Óbito', 'Soltura', 'Adotado', 'Atendido', 'Alta'
 * 3. Não deve possuir ocupação ativa (exit_date IS NULL) em kennel_occupations
 * 4. Projeção estrita: busca somente os campos necessários sem SELECT *
 */
export async function fetchWaitingAccommodationAnimals(): Promise<WaitingAccommodationAnimal[]> {
  try {
    // 1. Busca IDs de animais que possuem ocupação ativa no Supabase
    const { data: activeOccRows, error: occError } = await supabase
      .from('kennel_occupations')
      .select('animal_id')
      .is('exit_date', null);

    if (occError) {
      console.warn('[fetchWaitingAccommodationAnimals] Erro ao buscar ocupações ativas:', occError.message);
    }

    const activeAnimalIdSet = new Set((activeOccRows || []).map((o: any) => o.animal_id).filter(Boolean));

    // 2. Consulta no Supabase somente os campos estritamente necessários
    const { data: animalRows, error: animalError } = await supabase
      .from('animals')
      .select(`
        id,
        nome,
        especie,
        raca,
        condicao,
        data_cadastro,
        tem_tutor,
        tutor_id,
        solicitante_id,
        necessita_internacao,
        tipo_acomodacao_sugerida,
        justificativa_internacao,
        local_resgate,
        tutores (id, nome_completo),
        solicitantes (id, nome_completo)
      `)
      .not('condicao', 'in', '("Em Atendimento","Óbito","Soltura","Adotado","Atendido","Alta")')
      .or('condicao.eq.Em Tratamento,condicao.eq.Disponível para Adoção,necessita_internacao.eq.true')
      .order('data_cadastro', { ascending: true });

    if (animalError) {
      console.error('[fetchWaitingAccommodationAnimals] Erro ao buscar animais:', animalError);
      throw animalError;
    }

    // 3. Filtra os animais que NÃO estão com baia ativa no momento
    const eligible = (animalRows || []).filter((row: any) => !activeAnimalIdSet.has(row.id));

    // 4. Mapeia para a estrutura de WaitingAccommodationAnimal
    return eligible.map((row: any) => {
      const tutorData = row.tutores 
        ? { id: row.tutores.id, nomeCompleto: row.tutores.nome_completo }
        : undefined;

      const solicitanteData = row.solicitantes
        ? { id: row.solicitantes.id, nomeCompleto: row.solicitantes.nome_completo }
        : undefined;

      return {
        id: row.id,
        nome: row.nome || 'Sem Nome',
        especie: row.especie || 'Cão',
        raca: row.raca || 'SRD',
        condicao: row.condicao as AnimalCondicao,
        dataCadastro: row.data_cadastro,
        temTutor: !!row.tem_tutor,
        tutorId: row.tutor_id || undefined,
        solicitanteId: row.solicitante_id || undefined,
        necessitaInternacao: !!row.necessita_internacao,
        tipoAcomodacaoSugerida: row.tipo_acomodacao_sugerida || undefined,
        justificativaInternacao: row.justificativa_internacao || undefined,
        localResgate: row.local_resgate || undefined,
        tutor: tutorData,
        solicitante: solicitanteData,
      };
    });
  } catch (err) {
    console.warn('[fetchWaitingAccommodationAnimals] Exceção na consulta Supabase:', err);
    throw err;
  }
}

export interface DashboardMetrics {
  total: number;
  caes: number;
  gatos: number;
  emTratamento: number;
  disponivelAdocao: number;
  naoCastrados: number;
  cirurgiasAgendadas: number;
  resgatesMes: number;
  recentRescues: Array<{
    id: string;
    nome: string;
    especie: string;
    raca: string;
    condicao: string;
    localResgate?: string;
    dataResgate: string;
    foto?: string;
  }>;
  lastUpdated: string;
}

export const CLOSED_ANIMAL_CONDITIONS = [
  'Adotado', 'ADOTADO',
  'Óbito', 'ÓBITO', 'Obito', 'OBITO',
  'Soltura', 'SOLTURA',
  'Alta', 'ALTA'
] as const;

const CLOSED_CONDITIONS_IN_FILTER = `(${CLOSED_ANIMAL_CONDITIONS.map(c => `"${c}"`).join(',')})`;

/**
 * Consulta Agregada Oficial para o Dashboard Geral do SISBEM:
 * Executa contagens nativas (count: 'exact', head: true) diretamente no Supabase,
 * garantindo dados oficiais e atualizados de todos os animais do centro, sem tráfego de dados pesados.
 */
export async function fetchDashboardMetrics(): Promise<DashboardMetrics> {
  const { getSpTodayParts, addDaysToDateStr, isDateInSpPeriod } = await import('./dateUtils');
  const { year, month } = getSpTodayParts();
  const monthPadded = String(month + 1).padStart(2, '0');
  const lastDayNum = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const startOfMonth = `${year}-${monthPadded}-01`;
  const endOfMonth = `${year}-${monthPadded}-${String(lastDayNum).padStart(2, '0')}`;
  const bufferedStart = addDaysToDateStr(startOfMonth, -1);
  const bufferedEnd = addDaysToDateStr(endOfMonth, 2);

  const [
    totalRes,
    caesRes,
    gatosRes,
    tratRes,
    adocRes,
    castrRes,
    cirRes,
    resgRowsRes,
    recentRes
  ] = await Promise.all([
    supabase
      .from('animals')
      .select('id', { count: 'exact', head: true })
      .eq('tem_tutor', false)
      .not('condicao', 'in', CLOSED_CONDITIONS_IN_FILTER),
    supabase
      .from('animals')
      .select('id', { count: 'exact', head: true })
      .eq('tem_tutor', false)
      .not('condicao', 'in', CLOSED_CONDITIONS_IN_FILTER)
      .in('especie', ['Cão', 'CAO', 'C\u00e3o']),
    supabase
      .from('animals')
      .select('id', { count: 'exact', head: true })
      .eq('tem_tutor', false)
      .not('condicao', 'in', CLOSED_CONDITIONS_IN_FILTER)
      .in('especie', ['Gato', 'GATO']),
    supabase
      .from('animals')
      .select('id', { count: 'exact', head: true })
      .eq('tem_tutor', false)
      .eq('condicao', 'Em Tratamento'),
    supabase
      .from('animals')
      .select('id', { count: 'exact', head: true })
      .eq('tem_tutor', false)
      .eq('condicao', 'Disponível para Adoção'),
    supabase
      .from('animals')
      .select('id', { count: 'exact', head: true })
      .eq('tem_tutor', false)
      .not('condicao', 'in', CLOSED_CONDITIONS_IN_FILTER)
      .eq('castrado', false),
    supabase
      .from('surgeries')
      .select('id', { count: 'exact', head: true })
      .in('status', ['Agendada', 'AGENDADA', 'Em Pré-operatório', 'EM_PREPARO']),
    supabase
      .from('animals')
      .select('id, data_resgate, data_cadastro')
      .eq('tem_tutor', false)
      .or(`and(data_resgate.gte.${bufferedStart},data_resgate.lte.${bufferedEnd}),and(data_resgate.is.null,data_cadastro.gte.${bufferedStart},data_cadastro.lte.${bufferedEnd})`),
    supabase
      .from('animals')
      .select('id, nome, especie, raca, condicao, local_resgate, data_resgate, foto')
      .order('data_resgate', { ascending: false })
      .limit(10)
  ]);

  const resgatesMesCount = (resgRowsRes.data || []).filter((r: any) =>
    isDateInSpPeriod(r.data_resgate || r.data_cadastro, startOfMonth, endOfMonth)
  ).length;

  return {
    total: totalRes.count || 0,
    caes: caesRes.count || 0,
    gatos: gatosRes.count || 0,
    emTratamento: tratRes.count || 0,
    disponivelAdocao: adocRes.count || 0,
    naoCastrados: castrRes.count || 0,
    cirurgiasAgendadas: cirRes.count || 0,
    resgatesMes: resgatesMesCount,
    recentRescues: (recentRes.data || []).map((r: any) => ({
      id: r.id,
      nome: r.nome || 'Sem nome',
      especie: r.especie || 'Cão',
      raca: r.raca || 'SRD',
      condicao: r.condicao || 'Em Tratamento',
      localResgate: r.local_resgate || 'Local não informado',
      dataResgate: r.data_resgate || new Date().toISOString(),
      foto: r.foto || undefined
    })),
    lastUpdated: new Date().toISOString()
  };
}

/**
 * Busca a lista oficial no Supabase de animais internos (sem tutor) sob custódia ativa
 * que ainda não foram castrados (sem depender do cache local de 40 itens).
 */
export async function fetchUncastratedInternalAnimalsFromSupabase(): Promise<AnimalJoined[]> {
  const { data: rows, error } = await supabase
    .from('animals')
    .select(`
      id, nome, peso, idade, cor_pelagem, especie, raca, porte, sexo, castrado,
      microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, motivo,
      data_cadastro, usuario_responsavel_id, solicitante_id, tutor_id, condicao, resgate_samuvet,
      solicitantes (id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel)
    `)
    .eq('tem_tutor', false)
    .eq('castrado', false)
    .not('condicao', 'in', CLOSED_CONDITIONS_IN_FILTER)
    .order('data_cadastro', { ascending: false });

  if (error || !rows) {
    throw new Error(error?.message || 'Erro ao buscar animais não castrados no Supabase');
  }

  const { data: activeSurgeries } = await supabase
    .from('surgeries')
    .select('id, animal_id, data_agendada, horario, turno, tipo_cirurgia, status, prioridade, veterinario_responsavel_id, veterinario_responsavel_nome, observacoes_pre_operatorias, data_cadastro, usuario_criador_id')
    .in('status', ['Agendada', 'AGENDADA', 'Em Pré-operatório', 'EM_PREPARO']);

  const activeSurgMap = new Map<string, AgendamentoCirurgia>();
  (activeSurgeries || []).forEach((s: any) => {
    const mapped = mapSupabaseToSurgery(s);
    const tipoLower = (mapped.tipoCirurgia || '').toLowerCase();
    if (tipoLower.includes('castra') || tipoLower.includes('osh') || tipoLower.includes('orquiectomia')) {
      if (!activeSurgMap.has(mapped.animalId)) {
        activeSurgMap.set(mapped.animalId, mapped);
      }
    }
  });

  return rows.map((row: any) => {
    const base = mapSupabaseToAnimal(row);
    const solicitante = row.solicitantes ? mapSupabaseToSolicitante(row.solicitantes) : undefined;
    return {
      ...base,
      foto: '',
      solicitante,
      agendamentoCastracaoAtivo: activeSurgMap.get(base.id),
    } as AnimalJoined;
  });
}

export interface OfficialReportAnimalRow {
  id: string;
  nome: string;
  especie: string;
  raca: string;
  porte: string;
  sexo: string;
  castrado: boolean;
  microchipado?: boolean;
  numeroMicrochip?: string;
  temTutor: boolean;
  localResgate: string;
  dataResgate: string;
  dataCadastro: string;
  condicao: string;
  resgateSamuvet: boolean;
  solicitanteNome?: string;
  solicitanteTipo?: string;
}

export interface OfficialReportRecordRow {
  id: string;
  animalId: string;
  veterinarioId: string;
  dataAtendimento: string;
  diagnosticoClinico: string;
  tratamentoAmbulatorial: string;
  observacoesGerais: string;
  statusResultante: string;
  prescriptionsCount: number;
  animal?: {
    id: string;
    nome: string;
    especie: string;
    porte: string;
    sexo: string;
    temTutor: boolean;
    resgateSamuvet: boolean;
    condicao: string;
    solicitanteTipo?: string;
  };
}

export interface OfficialReportSurgeryRow {
  id: string;
  animalId: string;
  dataAgendada: string;
  dataRealizacao?: string;
  horario?: string;
  turno?: string;
  tipoCirurgia: string;
  status: string;
  prioridade: string;
  veterinarioResponsavelId?: string;
  veterinarioResponsavelNome?: string;
  realizadaPorId?: string;
  realizadaPorNome?: string;
  observacoesPreOperatorias?: string;
  observacoesPosOperatorias?: string;
  motivoCancelamento?: string;
  dataCadastro: string;
  animal?: {
    id: string;
    nome: string;
    especie: string;
    sexo: string;
    porte: string;
    temTutor: boolean;
    numeroMicrochip?: string;
  };
}

export interface OfficialReportOutcomeRow {
  id: string;
  animalId: string;
  animalNome: string;
  animalEspecie: string;
  animalTemTutor: boolean | null;
  statusAnterior: string | null;
  statusNovo: string;
  dataAlteracao: string;
  causaObito?: string;
  usuarioId?: string;
  source: 'animal_outcome' | 'status_log';
}

export interface OfficialReportOccupationRow {
  id: string;
  kennelId: string;
  kennelName: string;
  kennelType?: string;
  animalId: string;
  animalNome: string;
  animalEspecie?: string;
  animalTemTutor?: boolean;
  animalCondicao?: string;
  entryDate: string;
  exitDate?: string;
  justification: string;
  entryInPeriod: boolean;
  exitInPeriod: boolean;
  isHospitalDischarge: boolean;
}

export interface OfficialReportData {
  rescues: OfficialReportAnimalRow[];
  records: OfficialReportRecordRow[];
  surgeries: OfficialReportSurgeryRow[];
  outcomes: OfficialReportOutcomeRow[];
  occupations: OfficialReportOccupationRow[];
  usersById: Record<string, { id: string; name: string; crmv?: string; role?: string }>;
  limitations: string[];
  fetchedAt: string;
}

async function fetchAllPaged<T = any>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await buildQuery(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message || 'Erro ao consultar dados oficiais no Supabase');
    const batch = data || [];
    all.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

/**
 * Consulta oficial e enxuta ao Supabase para o Painel de Relatórios (ReportsPage.tsx).
 * Traz exclusivamente as colunas necessárias para cálculos, tabelas analíticas, impressão e CSV,
 * filtradas pelo período em America/Sao_Paulo e sem carregar fotos em Base64 ou anexos.
 */
export async function fetchOfficialReportData(bounds: {
  startDateStr: string;
  endDateStr: string;
  startUtcIso: string;
  endUtcIso: string;
  bufferedStartStr: string;
  bufferedEndStr: string;
}): Promise<OfficialReportData> {
  const { isDateInSpPeriod, toSpDateKey } = await import('./dateUtils');

  const [
    rescueRows,
    recordRows,
    surgeryRows,
    outcomeAnimalsRows,
    statusLogRows,
    occupationRows,
    usersRows,
  ] = await Promise.all([
    // 1. Resgates / Acolhimentos (tem_tutor = false no período)
    fetchAllPaged<any>((from, to) =>
      supabase
        .from('animals')
        .select('id, nome, especie, raca, porte, sexo, castrado, microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, data_cadastro, condicao, resgate_samuvet, solicitante_id, solicitantes(id, nome_completo, tipo)')
        .eq('tem_tutor', false)
        .or(`and(data_resgate.gte.${bounds.bufferedStartStr},data_resgate.lte.${bounds.bufferedEndStr}),and(data_resgate.is.null,data_cadastro.gte.${bounds.bufferedStartStr},data_cadastro.lte.${bounds.bufferedEndStr})`)
        .order('data_resgate', { ascending: false })
        .range(from, to)
    ),

    // 2. Atendimentos clínicos efetivos (inativo = false no período)
    fetchAllPaged<any>((from, to) =>
      supabase
        .from('clinical_records')
        .select('id, animal_id, veterinario_id, data_atendimento, inativo, diagnostico_clinico, tratamento_ambulatorial, observacoes_gerais, status_resultante, animals!left(id, nome, especie, porte, sexo, tem_tutor, resgate_samuvet, condicao, solicitantes(tipo))')
        .eq('inativo', false)
        .gte('data_atendimento', bounds.startUtcIso)
        .lte('data_atendimento', bounds.endUtcIso)
        .order('data_atendimento', { ascending: false })
        .range(from, to)
    ),

    // 3. Cirurgias e castrações relacionadas ao período (agendamento ou realização)
    fetchAllPaged<any>((from, to) =>
      supabase
        .from('surgeries')
        .select('id, animal_id, data_agendada, horario, turno, tipo_cirurgia, status, prioridade, veterinario_responsavel_id, veterinario_responsavel_nome, observacoes_pre_operatorias, observacoes_pos_operatorias, data_realizacao, realizada_por_id, realizada_por_nome, motivo_cancelamento, data_cadastro, animals!left(id, nome, especie, sexo, porte, tem_tutor, numero_microchip)')
        .or(`and(data_realizacao.gte.${bounds.bufferedStartStr},data_realizacao.lte.${bounds.bufferedEndStr}),and(data_agendada.gte.${bounds.bufferedStartStr},data_agendada.lte.${bounds.bufferedEndStr})`)
        .order('data_agendada', { ascending: false })
        .range(from, to)
    ),

    // 4a. Animais com desfechos oficiais (Adotado, Óbito, Soltura, Alta)
    fetchAllPaged<any>((from, to) =>
      supabase
        .from('animals')
        .select('id, nome, especie, tem_tutor, condicao, causa_obito, data_adocao, data_obito, data_soltura, data_resgate, data_cadastro')
        .in('condicao', ['Adotado', 'ADOTADO', 'Óbito', 'ÓBITO', 'Obito', 'OBITO', 'Soltura', 'SOLTURA', 'Alta', 'ALTA'])
        .range(from, to)
    ),

    // 4b. Histórico de status_logs no período (quando registrado)
    fetchAllPaged<any>((from, to) =>
      supabase
        .from('status_logs')
        .select('id, animal_id, status_anterior, status_novo, data_alteracao, usuario_id, prontuario_id, animals!left(id, nome, especie, tem_tutor, causa_obito)')
        .gte('data_alteracao', bounds.startUtcIso)
        .lte('data_alteracao', bounds.endUtcIso)
        .order('data_alteracao', { ascending: false })
        .range(from, to)
    ),

    // 5. Ocupações / internações de baias com entrada ou saída no período
    fetchAllPaged<any>((from, to) =>
      supabase
        .from('kennel_occupations')
        .select('id, kennel_id, animal_id, entry_date, exit_date, justification, kennels!left(id, name, type), animals!left(id, nome, especie, tem_tutor, condicao)')
        .or(`and(entry_date.gte.${bounds.startUtcIso},entry_date.lte.${bounds.endUtcIso}),and(exit_date.gte.${bounds.startUtcIso},exit_date.lte.${bounds.endUtcIso})`)
        .order('entry_date', { ascending: false })
        .range(from, to)
    ),

    // 6. Usuários / veterinários para exibição nominal (somente metadados leves)
    supabase.from('users').select('id, name, crmv, role')
  ]);

  // Busca contagem leve de receitas por prontuário do período (sem blobs)
  const recordIds = recordRows.map((r: any) => r.id).filter(Boolean);
  const rxCountByRecord = new Map<string, number>();
  if (recordIds.length > 0) {
    const chunkSize = 150;
    const chunks: string[][] = [];
    for (let i = 0; i < recordIds.length; i += chunkSize) {
      chunks.push(recordIds.slice(i, i + chunkSize));
    }
    const rxResponses = await Promise.all(
      chunks.map(chunk => supabase.from('prescriptions').select('prontuario_id').in('prontuario_id', chunk))
    );
    rxResponses.forEach(res => {
      (res.data || []).forEach((rx: any) => {
        if (rx.prontuario_id) {
          rxCountByRecord.set(rx.prontuario_id, (rxCountByRecord.get(rx.prontuario_id) || 0) + 1);
        }
      });
    });
  }

  const usersById: Record<string, { id: string; name: string; crmv?: string; role?: string }> = {};
  (usersRows.data || []).forEach((u: any) => {
    if (u?.id) {
      usersById[u.id] = { id: u.id, name: u.name || 'Profissional SISBEM', crmv: u.crmv || undefined, role: u.role || undefined };
    }
  });

  // Filtragem exata em America/Sao_Paulo para resgates
  const rescues: OfficialReportAnimalRow[] = rescueRows
    .filter((a: any) => isDateInSpPeriod(a.data_resgate || a.data_cadastro, bounds.startDateStr, bounds.endDateStr))
    .map((a: any) => ({
      id: a.id,
      nome: a.nome || 'Sem Nome',
      especie: a.especie || 'Cão',
      raca: a.raca || 'SRD',
      porte: a.porte || 'Médio',
      sexo: a.sexo || 'Macho',
      castrado: !!a.castrado,
      microchipado: !!a.microchipado,
      numeroMicrochip: a.numero_microchip || undefined,
      temTutor: !!a.tem_tutor,
      localResgate: a.local_resgate || '',
      dataResgate: a.data_resgate || a.data_cadastro || '',
      dataCadastro: a.data_cadastro || '',
      condicao: a.condicao || '',
      resgateSamuvet: !!a.resgate_samuvet,
      solicitanteNome: a.solicitantes?.nome_completo || undefined,
      solicitanteTipo: a.solicitantes?.tipo || undefined,
    }));

  // Filtragem exata para atendimentos clínicos finalizados (exclui rascunhos/não finalizados)
  const NON_FINALIZED_RECORD_STATUSES = new Set(['Rascunho', 'RASCUNHO', 'Em Andamento', 'EM_ANDAMENTO', 'Cancelado', 'CANCELADO']);
  const records: OfficialReportRecordRow[] = recordRows
    .filter((r: any) => {
      if (r.inativo) return false;
      if (r.status_resultante && NON_FINALIZED_RECORD_STATUSES.has(r.status_resultante)) return false;
      return isDateInSpPeriod(r.data_atendimento, bounds.startDateStr, bounds.endDateStr);
    })
    .map((r: any) => ({
      id: r.id,
      animalId: r.animal_id,
      veterinarioId: r.veterinario_id,
      dataAtendimento: r.data_atendimento,
      diagnosticoClinico: r.diagnostico_clinico || '',
      tratamentoAmbulatorial: r.tratamento_ambulatorial || '',
      observacoesGerais: r.observacoes_gerais || '',
      statusResultante: r.status_resultante || '',
      prescriptionsCount: rxCountByRecord.get(r.id) || 0,
      animal: r.animals ? {
        id: r.animals.id,
        nome: r.animals.nome || 'Sem Nome',
        especie: r.animals.especie || '',
        porte: r.animals.porte || '',
        sexo: r.animals.sexo || '',
        temTutor: !!r.animals.tem_tutor,
        resgateSamuvet: !!r.animals.resgate_samuvet,
        condicao: r.animals.condicao || '',
        solicitanteTipo: r.animals.solicitantes?.tipo || undefined,
      } : undefined,
    }));

  // Cirurgias no período (usando dataRealizacao para realizadas, dataAgendada para agendadas/canceladas)
  const surgeries: OfficialReportSurgeryRow[] = surgeryRows
    .filter((s: any) => {
      const statusUpper = String(s.status || '').toUpperCase();
      const isRealized = statusUpper === 'REALIZADA' || statusUpper === 'CONCLUIDA';
      const refDate = isRealized ? (s.data_realizacao || s.data_agendada) : s.data_agendada;
      return isDateInSpPeriod(refDate, bounds.startDateStr, bounds.endDateStr);
    })
    .map((s: any) => ({
      id: s.id,
      animalId: s.animal_id,
      dataAgendada: s.data_agendada || '',
      dataRealizacao: s.data_realizacao || undefined,
      horario: s.horario || undefined,
      turno: s.turno || undefined,
      tipoCirurgia: s.tipo_cirurgia || '',
      status: s.status || '',
      prioridade: s.prioridade || '',
      veterinarioResponsavelId: s.veterinario_responsavel_id || undefined,
      veterinarioResponsavelNome: s.veterinario_responsavel_nome || undefined,
      realizadaPorId: s.realizada_por_id || undefined,
      realizadaPorNome: s.realizada_por_nome || undefined,
      observacoesPreOperatorias: s.observacoes_pre_operatorias || undefined,
      observacoesPosOperatorias: s.observacoes_pos_operatorias || undefined,
      motivoCancelamento: s.motivo_cancelamento || undefined,
      dataCadastro: s.data_cadastro || '',
      animal: s.animals ? {
        id: s.animals.id,
        nome: s.animals.nome || 'Paciente',
        especie: s.animals.especie || '',
        sexo: s.animals.sexo || '',
        porte: s.animals.porte || '',
        temTutor: !!s.animals.tem_tutor,
        numeroMicrochip: s.animals.numero_microchip || undefined,
      } : undefined,
    }));

  // Desfechos oficiais consolidando public.animals + public.status_logs (sem duplicar o mesmo animal+desfecho)
  const outcomes: OfficialReportOutcomeRow[] = [];
  const outcomeDedup = new Set<string>();
  let outcomesMissingDate = 0;

  outcomeAnimalsRows.forEach((a: any) => {
    const condUpper = String(a.condicao || '').toUpperCase();
    let canonicalStatus = '';
    let eventDate: string | null = null;

    if (condUpper === 'ADOTADO') {
      canonicalStatus = AnimalCondicao.ADOTADO;
      eventDate = a.data_adocao || null;
    } else if (condUpper === 'ÓBITO' || condUpper === 'OBITO') {
      canonicalStatus = AnimalCondicao.OBITO;
      eventDate = a.data_obito || null;
    } else if (condUpper === 'SOLTURA') {
      canonicalStatus = AnimalCondicao.SOLTURA;
      eventDate = a.data_soltura || null;
    } else if (condUpper === 'ALTA') {
      canonicalStatus = AnimalCondicao.ALTA;
      eventDate = null;
    }

    if (!canonicalStatus) return;
    if (!eventDate) {
      outcomesMissingDate++;
      return;
    }

    if (isDateInSpPeriod(eventDate, bounds.startDateStr, bounds.endDateStr)) {
      const dedupKey = `${a.id}::${canonicalStatus}`;
      outcomeDedup.add(dedupKey);
      outcomes.push({
        id: `animal-${a.id}-${canonicalStatus}`,
        animalId: a.id,
        animalNome: a.nome || 'Sem Nome',
        animalEspecie: a.especie || '',
        animalTemTutor: typeof a.tem_tutor === 'boolean' ? a.tem_tutor : null,
        statusAnterior: null,
        statusNovo: canonicalStatus,
        dataAlteracao: eventDate,
        causaObito: a.causa_obito || undefined,
        source: 'animal_outcome',
      });
    }
  });

  statusLogRows.forEach((l: any) => {
    if (!isDateInSpPeriod(l.data_alteracao, bounds.startDateStr, bounds.endDateStr)) return;
    const novoUpper = String(l.status_novo || '').toUpperCase();
    let canonical = l.status_novo || '';
    if (novoUpper === 'ADOTADO') canonical = AnimalCondicao.ADOTADO;
    else if (novoUpper === 'ÓBITO' || novoUpper === 'OBITO') canonical = AnimalCondicao.OBITO;
    else if (novoUpper === 'SOLTURA') canonical = AnimalCondicao.SOLTURA;
    else if (novoUpper === 'ALTA') canonical = AnimalCondicao.ALTA;

    const dedupKey = `${l.animal_id}::${canonical}`;
    if (outcomeDedup.has(dedupKey)) return;
    outcomeDedup.add(dedupKey);

    outcomes.push({
      id: l.id,
      animalId: l.animal_id,
      animalNome: l.animals?.nome || 'Desconhecido',
      animalEspecie: l.animals?.especie || '',
      animalTemTutor: typeof l.animals?.tem_tutor === 'boolean' ? l.animals.tem_tutor : null,
      statusAnterior: l.status_anterior || null,
      statusNovo: canonical,
      dataAlteracao: l.data_alteracao,
      causaObito: l.animals?.causa_obito || undefined,
      usuarioId: l.usuario_id || undefined,
      source: 'status_log',
    });
  });

  outcomes.sort((a, b) => {
    const ka = toSpDateKey(a.dataAlteracao) || '';
    const kb = toSpDateKey(b.dataAlteracao) || '';
    return kb.localeCompare(ka);
  });

  // Ocupações de baias e classificação de Alta de Internação
  const occupations: OfficialReportOccupationRow[] = occupationRows
    .map((o: any) => {
      const entryInPeriod = isDateInSpPeriod(o.entry_date, bounds.startDateStr, bounds.endDateStr);
      const exitInPeriod = o.exit_date ? isDateInSpPeriod(o.exit_date, bounds.startDateStr, bounds.endDateStr) : false;
      const justLower = String(o.justification || '').toLowerCase();
      const condLower = String(o.animals?.condicao || '').toLowerCase();

      const isTransferExit = justLower.includes('transfer') || justLower.includes('remanejamento');
      const isTerminalExit =
        justLower.includes('óbito') || justLower.includes('obito') ||
        justLower.includes('soltura') || justLower.includes('adoção') || justLower.includes('adocao') ||
        condLower === 'óbito' || condLower === 'obito' || condLower === 'soltura' || condLower === 'adotado';
      const isHospitalDischarge = exitInPeriod && !isTransferExit && !isTerminalExit;

      return {
        id: o.id,
        kennelId: o.kennel_id,
        kennelName: o.kennels?.name || o.kennel_id,
        kennelType: o.kennels?.type || undefined,
        animalId: o.animal_id,
        animalNome: o.animals?.nome || 'Desconhecido',
        animalEspecie: o.animals?.especie || undefined,
        animalTemTutor: typeof o.animals?.tem_tutor === 'boolean' ? o.animals.tem_tutor : undefined,
        animalCondicao: o.animals?.condicao || undefined,
        entryDate: o.entry_date,
        exitDate: o.exit_date || undefined,
        justification: o.justification || '',
        entryInPeriod,
        exitInPeriod,
        isHospitalDischarge,
      };
    })
    .filter((o: OfficialReportOccupationRow) => o.entryInPeriod || o.exitInPeriod);

  // Notas transparentes sobre eventuais limitações dos dados históricos
  const limitations: string[] = [];
  if (outcomesMissingDate > 0) {
    limitations.push(`${outcomesMissingDate} animal(is) em condição encerrada não possuem data específica de desfecho preenchida e não foram atribuídos artificialmente a um período.`);
  }
  const hasAnyHistoricalStatusLogs = statusLogRows.some((l: any) =>
    ['Adotado', 'Óbito', 'Soltura', 'Alta'].includes(l.status_novo)
  );
  if (!hasAnyHistoricalStatusLogs) {
    limitations.push('O histórico em status_logs para desfechos antigos está incompleto no servidor; adoções, óbitos e solturas são reconstruídos pelos campos oficiais de data em animals (data_adocao, data_obito, data_soltura), e altas de internação pelas saídas registradas em kennel_occupations (excluindo transferências e óbitos/solturas/adoções).');
  }

  return {
    rescues,
    records,
    surgeries,
    outcomes,
    occupations,
    usersById,
    limitations,
    fetchedAt: new Date().toISOString(),
  };
}


/**
 * Consulta estritamente os metadados leves da ficha da clínica conveniada.
 * Zero impacto no tráfego de dados (egress) - o campo arquivo pesado é omitido.
 */
export async function fetchAnimalOriginDocumentMeta(animalId: string): Promise<AnimalOriginDocument | null> {
  if (!animalId) return null;
  try {
    const res = await fetch(`/api/animals/${animalId}/origin-document`);
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.document) {
        return data.document;
      }
    }
  } catch (err) {
    console.warn('Erro ao consultar metadados do documento de origem via API:', err);
  }

  // Fallback: consulta direta no Supabase caso a API REST esteja indisponível
  try {
    const { data: row, error } = await supabase
      .from('animal_origin_documents')
      .select('id, animal_id, clinica_origem, nome_arquivo, tipo_mime, tamanho_bytes, data_anexo, created_at')
      .eq('animal_id', animalId)
      .maybeSingle();

    if (!error && row) {
      return {
        id: row.id,
        animalId: row.animal_id,
        clinicaOrigem: row.clinica_origem,
        nomeArquivo: row.nome_arquivo,
        tipoMime: row.tipo_mime,
        tamanhoBytes: row.tamanho_bytes,
        dataAnexo: row.data_anexo,
        createdAt: row.created_at,
      };
    }
  } catch (_) {}

  return null;
}

/**
 * Consulta o arquivo completo sob demanda estritamente quando o usuário clica em "Visualizar" ou "Baixar".
 */
export async function fetchAnimalOriginDocumentContent(animalId: string): Promise<string | null> {
  if (!animalId) return null;
  try {
    const res = await fetch(`/api/animals/${animalId}/origin-document/content`);
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.document?.arquivo) {
        return data.document.arquivo;
      }
    }
  } catch (err) {
    console.warn('Erro ao carregar conteúdo do documento de origem via API:', err);
  }

  // Fallback direto no Supabase
  try {
    const { data: row, error } = await supabase
      .from('animal_origin_documents')
      .select('arquivo')
      .eq('animal_id', animalId)
      .maybeSingle();

    if (!error && row?.arquivo) {
      return row.arquivo;
    }
  } catch (_) {}

  return null;
}

/**
 * Salva ou atualiza a ficha de atendimento da clínica conveniada vinculada ao animal.
 */
export async function saveAnimalOriginDocument(
  animalId: string,
  doc: {
    clinicaOrigem: string;
    nomeArquivo: string;
    tipoMime: string;
    tamanhoBytes?: number;
    dataAnexo?: string;
    arquivo: string;
  }
): Promise<boolean> {
  if (!animalId || !doc.clinicaOrigem || !doc.nomeArquivo || !doc.arquivo) {
    return false;
  }

  try {
    const res = await fetch(`/api/animals/${animalId}/origin-document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    });

    if (res.ok) {
      return true;
    }
  } catch (err) {
    console.warn('Erro ao salvar documento de origem via API:', err);
  }

  // Fallback direto no Supabase
  try {
    const docId = crypto.randomUUID();
    const { error } = await supabase.from('animal_origin_documents').upsert({
      id: docId,
      animal_id: animalId,
      clinica_origem: doc.clinicaOrigem,
      nome_arquivo: doc.nomeArquivo,
      tipo_mime: doc.tipoMime,
      tamanho_bytes: doc.tamanhoBytes || 0,
      data_anexo: doc.dataAnexo || new Date().toISOString(),
      arquivo: doc.arquivo,
    }, { onConflict: 'animal_id' });

    return !error;
  } catch (_) {
    return false;
  }
}

/**
 * Remove a ficha de atendimento da clínica conveniada vinculada ao animal.
 */
export async function deleteAnimalOriginDocument(animalId: string): Promise<boolean> {
  if (!animalId) return false;
  try {
    const res = await fetch(`/api/animals/${animalId}/origin-document`, {
      method: 'DELETE',
    });
    if (res.ok) return true;
  } catch (err) {
    console.warn('Erro ao remover documento de origem via API:', err);
  }

  try {
    const { error } = await supabase
      .from('animal_origin_documents')
      .delete()
      .eq('animal_id', animalId);
    return !error;
  } catch (_) {
    return false;
  }
}

/**
 * Busca a programação cirúrgica diretamente do Supabase com os dados leves do paciente vinculado
 * (incluindo animais que não estão nos 40 registros mais recentes do localStorage).
 */
export async function fetchSurgeriesJoinedFromSupabase(): Promise<CirurgiaJoined[] | null> {
  try {
    const { data: rows, error } = await supabase
      .from('surgeries')
      .select(`
        id, animal_id, data_agendada, horario, turno, tipo_cirurgia, status, prioridade, veterinario_responsavel_id, veterinario_responsavel_nome, observacoes_pre_operatorias, observacoes_pos_operatorias, receitas_pos_operatorias, data_realizacao, realizada_por_id, realizada_por_nome, motivo_cancelamento, data_cadastro, usuario_criador_id,
        animals (
          id, nome, peso, idade, cor_pelagem, especie, raca, porte, sexo, castrado, microchipado, numero_microchip, tem_tutor, local_resgate, data_resgate, condicao, tutor_id, solicitante_id, usuario_responsavel_id,
          tutores (id, nome_completo, cpf, telefone, endereco, tem_cad_unico, data_cadastro),
          solicitantes (id, nome_completo, cpf, telefone, tipo, codigo_ong, responsavel, endereco, email)
        )
      `)
      .order('data_agendada', { ascending: true });

    if (error || !rows) return null;

    const users = typeof window !== 'undefined' ? db.getUsers() : [];
    const localAnimals = typeof window !== 'undefined' ? db.getAnimalsJoined() : [];
    const localCirurgias: AgendamentoCirurgia[] = [];

    const joined: CirurgiaJoined[] = rows.map((row: any) => {
      const base = mapSupabaseToSurgery(row);
      localCirurgias.push(base);

      let animalJoined: AnimalJoined | undefined = localAnimals.find(a => a.id === base.animalId);
      if (row.animals) {
        const mappedAnimal = mapSupabaseToAnimal(row.animals);
        const mappedTutor = row.animals.tutores ? mapSupabaseToTutor(row.animals.tutores) : animalJoined?.tutor;
        const mappedSolicitante = row.animals.solicitantes ? mapSupabaseToSolicitante(row.animals.solicitantes) : animalJoined?.solicitante;
        animalJoined = {
          ...(animalJoined || {}),
          ...mappedAnimal,
          foto: animalJoined?.foto || '',
          tutor: mappedTutor,
          solicitante: mappedSolicitante,
          historico: animalJoined?.historico || [],
          statusLogs: animalJoined?.statusLogs || [],
        } as AnimalJoined;
      }

      const vet = base.veterinarioResponsavelId ? users.find(u => u.id === base.veterinarioResponsavelId) : undefined;
      const criador = users.find(u => u.id === base.usuarioCriadorId);

      return {
        ...base,
        animal: animalJoined,
        veterinarioResponsavel: vet,
        usuarioCriador: criador
      };
    });

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('sisbem_cirurgias', JSON.stringify(localCirurgias));
      } catch (_) {}
    }

    return joined.sort((a, b) => {
      const dateDiff = new Date(a.dataAgendada).getTime() - new Date(b.dataAgendada).getTime();
      if (dateDiff !== 0) return dateDiff;
      return (a.horario || '').localeCompare(b.horario || '');
    });
  } catch (err) {
    console.warn('Erro ao buscar cirurgias no Supabase:', err);
    return null;
  }
}

