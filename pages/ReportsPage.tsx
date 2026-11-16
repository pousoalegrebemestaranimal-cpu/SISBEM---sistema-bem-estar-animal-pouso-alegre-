import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { db } from '../services/db';
import { AnimalCondicao, Especie, Porte, Sexo, CirurgiaStatus } from '../types';
import {
  fetchOfficialReportData,
  OfficialReportData,
} from '../src/lib/supabaseQueries';
import {
  ReportPeriodType,
  computePeriodBounds,
  formatSpDate,
  formatSpDateTime,
  getSpTodayParts,
  getSpTodayStr,
} from '../src/lib/dateUtils';
import { 
  FileText, Printer, Download, Calendar, Dog, Cat, Stethoscope, 
  Heart, Skull, CheckCircle2, BarChart2, RefreshCw, 
  AlertCircle, Eye, X, FileCheck, Scissors, Loader2, ChevronLeft, ChevronRight
} from 'lucide-react';
import { format } from 'date-fns';

type PeriodType = ReportPeriodType;
type TabType = 'RESUMO' | 'ANIMAIS' | 'ATENDIMENTOS' | 'CIRURGIAS' | 'DESFECHOS' | 'ACOMODACOES';
type ReportFormat = 'RESUMIDO' | 'ANALITICO';

const ITEMS_PER_PAGE = 25;

const cleanRecordSummaryText = (text?: string): string => {
  if (!text) return '-';
  const stripped = text.replace(/\[CURATIVO:[\s\S]*?\[\/CURATIVO\]/g, '').trim();
  return stripped || '-';
};

const isCastrationProcedure = (tipoCirurgia?: string): boolean => {
  const tipo = (tipoCirurgia || '').trim().toLowerCase();
  if (!tipo) return false;
  return tipo.includes('castra') || tipo.includes('osh') || tipo.includes('orquiectomia');
};

const isRealizedSurgeryStatus = (status?: string): boolean => {
  const up = String(status || '').trim().toUpperCase();
  return up === 'REALIZADA' || up === 'CONCLUIDA' || status === CirurgiaStatus.REALIZADA;
};

const isCanceledSurgeryStatus = (status?: string): boolean => {
  const up = String(status || '').trim().toUpperCase();
  return up === 'CANCELADA' || status === CirurgiaStatus.CANCELADA;
};

const isScheduledSurgeryStatus = (status?: string): boolean => {
  const up = String(status || '').trim().toUpperCase();
  return (
    status === CirurgiaStatus.AGENDADA ||
    status === CirurgiaStatus.EM_PREPARO ||
    up === 'AGENDADA' ||
    up === 'EM_PREPARO' ||
    up === 'EM PRÉ-OPERATÓRIO'
  );
};

const ReportsPage: React.FC = () => {
  const currentUser = db.getCurrentUser();
  const initialTodayStr = useMemo(() => getSpTodayStr(), []);
  const initialParts = useMemo(() => getSpTodayParts(), []);
  
  // Estados para filtros de período (inicializados em America/Sao_Paulo)
  const [periodType, setPeriodType] = useState<PeriodType>('MENSAL');
  const [reportFormat, setReportFormat] = useState<ReportFormat>('RESUMIDO');
  const [selectedDate, setSelectedDate] = useState<string>(initialTodayStr);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialParts.month);
  const [selectedYear, setSelectedYear] = useState<number>(initialParts.year);
  const [customStartDate, setCustomStartDate] = useState<string>(
    `${initialParts.year}-${String(initialParts.month + 1).padStart(2, '0')}-01`
  );
  const [customEndDate, setCustomEndDate] = useState<string>(initialTodayStr);

  // Filtros adicionais de dados
  const [filterEspecie, setFilterEspecie] = useState<string>('TODOS');
  const [filterOrigem, setFilterOrigem] = useState<string>('TODOS'); // TODOS, INTERNO, EXTERNO

  // Aba ativa e paginação das tabelas detalhadas
  const [activeTab, setActiveTab] = useState<TabType>('RESUMO');
  const [tablePage, setTablePage] = useState<number>(1);

  // Estado para Modal de Pré-visualização de Impressão Completa
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);

  // Estado dos dados oficiais consultados diretamente no Supabase
  const [reportData, setReportData] = useState<OfficialReportData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const periodCacheRef = useRef<Map<string, OfficialReportData>>(new Map());
  const activeRequestIdRef = useRef<number>(0);

  // Calcular o intervalo de datas do período selecionado em America/Sao_Paulo
  const periodBounds = useMemo(() => {
    return computePeriodBounds({
      periodType,
      selectedDate,
      selectedMonth,
      selectedYear,
      customStartDate,
      customEndDate,
    });
  }, [periodType, selectedDate, selectedMonth, selectedYear, customStartDate, customEndDate]);

  const { periodDescription, periodBadge } = periodBounds;

  const loadOfficialData = useCallback(async (forceRefresh = false) => {
    const cacheKey = `${periodBounds.startDateStr}__${periodBounds.endDateStr}`;
    if (!forceRefresh && periodCacheRef.current.has(cacheKey)) {
      setReportData(periodCacheRef.current.get(cacheKey)!);
      setLoadError(null);
      setIsLoading(false);
      return;
    }

    const reqId = ++activeRequestIdRef.current;
    setIsLoading(true);
    setLoadError(null);

    try {
      const data = await fetchOfficialReportData(periodBounds);
      if (activeRequestIdRef.current !== reqId) return;
      periodCacheRef.current.set(cacheKey, data);
      setReportData(data);
    } catch (err: any) {
      if (activeRequestIdRef.current !== reqId) return;
      console.error('[ReportsPage] Erro ao carregar dados oficiais do Supabase:', err);
      setLoadError(err?.message || 'Não foi possível consultar a base oficial no Supabase.');
    } finally {
      if (activeRequestIdRef.current === reqId) {
        setIsLoading(false);
      }
    }
  }, [periodBounds]);

  useEffect(() => {
    loadOfficialData(false);
  }, [loadOfficialData]);

  // Reinicia paginação ao trocar aba, período ou filtros
  useEffect(() => {
    setTablePage(1);
  }, [activeTab, periodBounds.startDateStr, periodBounds.endDateStr, filterEspecie, filterOrigem, reportFormat]);

  const usersById = reportData?.usersById || {};

  // Animais Acolhidos / Resgatados no Centro (apenas animais sem tutor / internos)
  const acolhidosAnimals = useMemo(() => {
    const list = reportData?.rescues || [];
    if (filterOrigem === 'EXTERNO') return [];
    return list.filter(animal => {
      if (filterEspecie !== 'TODOS' && animal.especie !== filterEspecie) return false;
      return true;
    });
  }, [reportData, filterEspecie, filterOrigem]);

  // Filtrar Atendimentos Veterinários finalizados no período
  const filteredRecords = useMemo(() => {
    const list = reportData?.records || [];
    return list.filter(rec => {
      if (filterEspecie !== 'TODOS' && rec.animal?.especie !== filterEspecie) return false;
      if (filterOrigem === 'INTERNO' && (!rec.animal || rec.animal.temTutor)) return false;
      if (filterOrigem === 'EXTERNO' && (!rec.animal || !rec.animal.temTutor)) return false;
      return true;
    });
  }, [reportData, filterEspecie, filterOrigem]);

  // Filtrar Desfechos Oficiais (Adoções, Solturas, Óbitos) no período
  const filteredOutcomes = useMemo(() => {
    const list = reportData?.outcomes || [];
    return list.filter(item => {
      if (filterEspecie !== 'TODOS' && item.animalEspecie !== filterEspecie) return false;
      if (filterOrigem === 'INTERNO' && item.animalTemTutor !== false) return false;
      if (filterOrigem === 'EXTERNO' && item.animalTemTutor !== true) return false;
      return true;
    });
  }, [reportData, filterEspecie, filterOrigem]);

  // Filtrar Acomodações/Ocupações de Baias ocorridas no período
  const filteredOccupations = useMemo(() => {
    const list = reportData?.occupations || [];
    return list.filter(occ => {
      if (filterEspecie !== 'TODOS' && occ.animalEspecie !== filterEspecie) return false;
      if (filterOrigem === 'INTERNO' && occ.animalTemTutor !== false) return false;
      if (filterOrigem === 'EXTERNO' && occ.animalTemTutor !== true) return false;
      return true;
    });
  }, [reportData, filterEspecie, filterOrigem]);

  // Filtrar Cirurgias e Agendamentos no período
  const filteredCirurgias = useMemo(() => {
    const list = reportData?.surgeries || [];
    return list.filter(cirurgia => {
      if (filterEspecie !== 'TODOS' && cirurgia.animal?.especie !== filterEspecie) return false;
      if (filterOrigem === 'INTERNO' && (!cirurgia.animal || cirurgia.animal.temTutor)) return false;
      if (filterOrigem === 'EXTERNO' && (!cirurgia.animal || !cirurgia.animal.temTutor)) return false;
      return true;
    });
  }, [reportData, filterEspecie, filterOrigem]);

  // Métricas Consolidadas do Relatório (100% baseadas na consulta oficial do Supabase)
  const metrics = useMemo(() => {
    const totalEntradas = acolhidosAnimals.length;
    const caesEntradas = acolhidosAnimals.filter(a => a.especie === Especie.CAO).length;
    const gatosEntradas = acolhidosAnimals.filter(a => a.especie === Especie.GATO).length;
    const internosEntradas = acolhidosAnimals.length;
    const externosEntradas = 0;
    const samuvetResgates = acolhidosAnimals.filter(a => a.resgateSamuvet).length;

    const totalAtendimentos = filteredRecords.length;
    const animaisUnicosAtendidos = new Set(filteredRecords.map(r => r.animalId)).size;
    // Regra estrita: apenas registros com animal vinculado são classificados; registros órfãos ficam em atendimentosSemVinculo
    const atendimentosInternos = filteredRecords.filter(r => r.animal && !r.animal.temTutor).length;
    const atendimentosExternos = filteredRecords.filter(r => r.animal && r.animal.temTutor).length;
    const atendimentosSemVinculo = filteredRecords.filter(r => !r.animal).length;
    const atendimentosInstitucionais = filteredRecords.filter(
      r => r.animal?.solicitanteTipo === 'ONG' || r.animal?.solicitanteTipo === 'ORGAO_PUBLICO'
    ).length;

    // Métricas de Cirurgias e Castrações (somente status realizada; sem classificar vazio como castração)
    const cirurgiasRealizadas = filteredCirurgias.filter(c => isRealizedSurgeryStatus(c.status));
    const cirurgiasAgendadasList = filteredCirurgias.filter(c => isScheduledSurgeryStatus(c.status));
    const cirurgiasCanceladasList = filteredCirurgias.filter(c => isCanceledSurgeryStatus(c.status));

    const castracoesRealizadas = cirurgiasRealizadas.filter(c => isCastrationProcedure(c.tipoCirurgia));
    const totalCastracoesRealizadas = castracoesRealizadas.length;
    const castracoesCaes = castracoesRealizadas.filter(c => c.animal?.especie === Especie.CAO).length;
    const castracoesGatos = castracoesRealizadas.filter(c => c.animal?.especie === Especie.GATO).length;
    const castracoesInternos = castracoesRealizadas.filter(c => c.animal && !c.animal.temTutor).length;
    const castracoesExternos = castracoesRealizadas.filter(c => c.animal && c.animal.temTutor).length;

    // Desfechos do período (fonte oficial animals + status_logs)
    const adocoesNoPeriodo = filteredOutcomes.filter(l => l.statusNovo === AnimalCondicao.ADOTADO).length;
    const solturasNoPeriodo = filteredOutcomes.filter(l => l.statusNovo === AnimalCondicao.SOLTURA).length;
    const obitosLogs = filteredOutcomes.filter(l => l.statusNovo === AnimalCondicao.OBITO);
    const obitosNoPeriodo = obitosLogs.length;

    let obitosNaturalNoPeriodo = 0;
    let obitosEutanasiaNoPeriodo = 0;
    obitosLogs.forEach(l => {
      const causa = (l.causaObito || '').toLowerCase();
      if (causa.includes('eutaná') || causa.includes('eutana')) {
        obitosEutanasiaNoPeriodo++;
      } else {
        obitosNaturalNoPeriodo++;
      }
    });

    // Separação clara de Altas:
    // A. Alta clínica (conclusão de atendimento ambulatorial: status_resultante 'Atendido' ou 'Alta')
    const altasClinicasNoPeriodo = filteredRecords.filter(
      r => r.statusResultante === AnimalCondicao.ATENDIDO || r.statusResultante === AnimalCondicao.ALTA
    ).length;
    // B. Alta de internação (saída efetiva de acomodação/baia excluindo transferências e óbitos/solturas/adoções)
    const altasInternacaoNoPeriodo = filteredOccupations.filter(o => o.isHospitalDischarge).length;

    const portePequeno = acolhidosAnimals.filter(a => a.porte === Porte.PEQUENO).length;
    const porteMedio = acolhidosAnimals.filter(a => a.porte === Porte.MEDIO).length;
    const porteGrande = acolhidosAnimals.filter(a => a.porte === Porte.GRANDE).length;

    return {
      totalEntradas,
      caesEntradas,
      gatosEntradas,
      internosEntradas,
      externosEntradas,
      samuvetResgates,
      totalAtendimentos,
      animaisUnicosAtendidos,
      atendimentosInternos,
      atendimentosExternos,
      atendimentosSemVinculo,
      atendimentosInstitucionais,
      totalCastracoesRealizadas,
      castracoesCaes,
      castracoesGatos,
      castracoesInternos,
      castracoesExternos,
      totalCirurgiasRealizadas: cirurgiasRealizadas.length,
      cirurgiasAgendadas: cirurgiasAgendadasList.length,
      cirurgiasCanceladas: cirurgiasCanceladasList.length,
      adocoesNoPeriodo,
      solturasNoPeriodo,
      obitosNoPeriodo,
      obitosNaturalNoPeriodo,
      obitosEutanasiaNoPeriodo,
      altasClinicasNoPeriodo,
      altasInternacaoNoPeriodo,
      portePequeno,
      porteMedio,
      porteGrande,
      taxaSucessoSaidas: totalEntradas > 0 ? Math.round(((adocoesNoPeriodo + solturasNoPeriodo + altasInternacaoNoPeriodo) / totalEntradas) * 100) : 0
    };
  }, [acolhidosAnimals, filteredRecords, filteredOutcomes, filteredOccupations, filteredCirurgias]);

  // Quantitativo Consolidado de Serviços Prestados no Período
  const serviceCounts = useMemo(() => {
    const totalResgates = acolhidosAnimals.length;
    const caesResgatados = acolhidosAnimals.filter(a => a.especie === Especie.CAO).length;
    const gatosResgatados = acolhidosAnimals.filter(a => a.especie === Especie.GATO).length;
    const outrosResgatados = acolhidosAnimals.filter(a => a.especie !== Especie.CAO && a.especie !== Especie.GATO).length;
    const samuvetResgates = acolhidosAnimals.filter(a => a.resgateSamuvet).length;
    const semTutorResgates = acolhidosAnimals.length;
    const comTutorResgates = 0;

    const portePequeno = acolhidosAnimals.filter(a => a.porte === Porte.PEQUENO).length;
    const porteMedio = acolhidosAnimals.filter(a => a.porte === Porte.MEDIO).length;
    const porteGrande = acolhidosAnimals.filter(a => a.porte === Porte.GRANDE).length;

    const totalAtendimentos = filteredRecords.length;
    const animaisUnicosAtendidos = new Set(filteredRecords.map(r => r.animalId)).size;
    const atendimentosInternos = filteredRecords.filter(r => r.animal && !r.animal.temTutor).length;
    const atendimentosExternos = filteredRecords.filter(r => r.animal && r.animal.temTutor).length;
    const atendimentosSemVinculo = filteredRecords.filter(r => !r.animal).length;
    const atendimentosInstitucionais = filteredRecords.filter(
      r => r.animal?.solicitanteTipo === 'ONG' || r.animal?.solicitanteTipo === 'ORGAO_PUBLICO'
    ).length;

    const cirurgiasRealizadas = filteredCirurgias.filter(c => isRealizedSurgeryStatus(c.status));
    const cirurgiasAgendadas = filteredCirurgias.filter(c => isScheduledSurgeryStatus(c.status)).length;
    const cirurgiasCanceladas = filteredCirurgias.filter(c => isCanceledSurgeryStatus(c.status)).length;
    const castracoesRealizadas = cirurgiasRealizadas.filter(c => isCastrationProcedure(c.tipoCirurgia));

    const totalCastracoesRealizadas = castracoesRealizadas.length;
    const castracoesCaes = castracoesRealizadas.filter(c => c.animal?.especie === Especie.CAO).length;
    const castracoesGatos = castracoesRealizadas.filter(c => c.animal?.especie === Especie.GATO).length;
    const castracoesMachos = castracoesRealizadas.filter(c => c.animal?.sexo === Sexo.MACHO).length;
    const castracoesFemeas = castracoesRealizadas.filter(c => c.animal?.sexo === Sexo.FEMEA).length;
    const castracoesInternos = castracoesRealizadas.filter(c => c.animal && !c.animal.temTutor).length;
    const castracoesExternos = castracoesRealizadas.filter(c => c.animal && c.animal.temTutor).length;

    const outrasCirurgiasRealizadas = cirurgiasRealizadas.length - totalCastracoesRealizadas;
    const totalCirurgiasRealizadas = cirurgiasRealizadas.length;

    const diagnosticoCounts: Record<string, number> = {
      'Tumores': 0,
      'Traumas': 0,
      'Suspeita cinomose': 0,
      'Suspeita parvovirose': 0,
      'Suspeita esporotricose': 0,
      'Suspeita envenenamento': 0,
      'Suspeita hemoparasitose': 0,
      'Miíases': 0,
      'Outro': 0,
      'Não Informado': 0
    };

    filteredRecords.forEach(r => {
      const diag = (r.diagnosticoClinico || '').trim();
      if (!diag) {
        diagnosticoCounts['Não Informado']++;
        return;
      }
      const diagLower = diag.toLowerCase();

      if (diagLower.includes('tumor')) {
        diagnosticoCounts['Tumores']++;
      } else if (diagLower.includes('trauma')) {
        diagnosticoCounts['Traumas']++;
      } else if (diagLower.includes('cinomose')) {
        diagnosticoCounts['Suspeita cinomose']++;
      } else if (diagLower.includes('parvovirose')) {
        diagnosticoCounts['Suspeita parvovirose']++;
      } else if (diagLower.includes('esporotricose')) {
        diagnosticoCounts['Suspeita esporotricose']++;
      } else if (diagLower.includes('envenenamento')) {
        diagnosticoCounts['Suspeita envenenamento']++;
      } else if (diagLower.includes('hemoparasitose')) {
        diagnosticoCounts['Suspeita hemoparasitose']++;
      } else if (diagLower.includes('miíase') || diagLower.includes('miiase') || diagLower.includes('miíases') || diagLower.includes('miiases')) {
        diagnosticoCounts['Miíases']++;
      } else {
        diagnosticoCounts['Outro']++;
      }
    });

    const adocoes = filteredOutcomes.filter(l => l.statusNovo === AnimalCondicao.ADOTADO).length;
    const solturas = filteredOutcomes.filter(l => l.statusNovo === AnimalCondicao.SOLTURA).length;
    const altasClinicas = filteredRecords.filter(
      r => r.statusResultante === AnimalCondicao.ATENDIDO || r.statusResultante === AnimalCondicao.ALTA
    ).length;
    const altasInternacao = filteredOccupations.filter(o => o.isHospitalDischarge).length;
    const obitosLogs = filteredOutcomes.filter(l => l.statusNovo === AnimalCondicao.OBITO);
    const obitos = obitosLogs.length;

    let obitosNatural = 0;
    let obitosEutanasia = 0;

    obitosLogs.forEach(l => {
      const causa = (l.causaObito || '').toLowerCase();
      if (causa.includes('eutaná') || causa.includes('eutana')) {
        obitosEutanasia++;
      } else {
        obitosNatural++;
      }
    });

    const totalDesfechos = adocoes + solturas + obitos;

    const totalAcomodacoes = filteredOccupations.length;
    const novasInternacoes = filteredOccupations.filter(o => o.entryInPeriod).length;
    const animaisUnicosInternados = new Set(filteredOccupations.map(o => o.animalId)).size;
    const acomodacoesLiberadas = filteredOccupations.filter(o => o.exitInPeriod).length;
    const acomodacoesAtivas = filteredOccupations.filter(o => !o.exitDate).length;

    return {
      totalResgates,
      caesResgatados,
      gatosResgatados,
      outrosResgatados,
      samuvetResgates,
      semTutorResgates,
      comTutorResgates,
      portePequeno,
      porteMedio,
      porteGrande,
      totalAtendimentos,
      animaisUnicosAtendidos,
      atendimentosInternos,
      atendimentosExternos,
      atendimentosSemVinculo,
      atendimentosInstitucionais,
      totalCastracoesRealizadas,
      castracoesCaes,
      castracoesGatos,
      castracoesMachos,
      castracoesFemeas,
      castracoesInternos,
      castracoesExternos,
      outrasCirurgiasRealizadas,
      totalCirurgiasRealizadas,
      cirurgiasAgendadas,
      cirurgiasCanceladas,
      diagnosticoCounts,
      adocoes,
      solturas,
      altasClinicas,
      altasInternacao,
      obitos,
      obitosNatural,
      obitosEutanasia,
      totalDesfechos,
      totalAcomodacoes,
      novasInternacoes,
      animaisUnicosInternados,
      acomodacoesLiberadas,
      acomodacoesAtivas
    };
  }, [acolhidosAnimals, filteredRecords, filteredOutcomes, filteredOccupations, filteredCirurgias]);

  // Gerar HTML limpo para janela de impressão popup
  const getPrintHTML = () => {
    const currentDate = formatSpDateTime(new Date());
    const isResumido = reportFormat === 'RESUMIDO';

    const animalsRows = acolhidosAnimals.map(a => `
      <tr>
        <td><strong>${a.nome}</strong> ${a.resgateSamuvet ? '<span style="background:#fef3c7;color:#92400e;padding:1px 4px;font-size:9px;border-radius:2px;">SAMUVET</span>' : ''}<br><span style="color:#64748b;font-size:10px;">${a.raca || 'SRD'}</span></td>
        <td>${a.especie} • ${a.porte} • ${a.sexo}</td>
        <td>${a.temTutor ? 'Com Tutor (Externo)' : 'Sem Tutor (Interno)'}</td>
        <td>${formatSpDate(a.dataResgate)}</td>
        <td>${a.solicitanteNome || 'Direto'}</td>
        <td><strong>${a.condicao}</strong></td>
      </tr>
    `).join('');

    const recordsRows = filteredRecords.map(r => `
      <tr>
        <td>${formatSpDateTime(r.dataAtendimento)}</td>
        <td><strong>${r.animal?.nome || 'Sem vínculo'}</strong></td>
        <td>${cleanRecordSummaryText(r.tratamentoAmbulatorial || r.observacoesGerais)}</td>
        <td>${r.diagnosticoClinico || '-'}</td>
        <td><strong>${r.statusResultante || '-'}</strong></td>
      </tr>
    `).join('');

    const logsRows = filteredOutcomes.map(l => {
      const user = l.usuarioId ? usersById[l.usuarioId] : undefined;
      return `
        <tr>
          <td>${formatSpDateTime(l.dataAlteracao)}</td>
          <td><strong>${l.animalNome}</strong></td>
          <td>${l.statusAnterior || '-'}</td>
          <td><strong>${l.statusNovo}</strong></td>
          <td>${user?.name || (l.source === 'animal_outcome' ? 'Registro Oficial do Animal' : 'Sistema')}</td>
        </tr>
      `;
    }).join('');

    const occRows = filteredOccupations.map(o => `
      <tr>
        <td><strong>${o.kennelName}</strong></td>
        <td>${o.animalNome}</td>
        <td>${formatSpDateTime(o.entryDate)}</td>
        <td>${o.exitDate ? formatSpDateTime(o.exitDate) : 'Ocupado Atualmente'}</td>
        <td>${o.justification || '-'}</td>
      </tr>
    `).join('');

    const cirurgiasRows = filteredCirurgias.map(c => {
      const isRealized = isRealizedSurgeryStatus(c.status);
      const dataStr = isRealized ? (c.dataRealizacao || c.dataAgendada) : c.dataAgendada;
      const vetName =
        c.realizadaPorNome ||
        c.veterinarioResponsavelNome ||
        (c.veterinarioResponsavelId ? usersById[c.veterinarioResponsavelId]?.name : undefined) ||
        '-';
      const obsText = c.observacoesPosOperatorias || c.observacoesPreOperatorias || c.motivoCancelamento || '-';
      return `
        <tr>
          <td>${formatSpDate(dataStr)} ${c.horario ? '(' + c.horario + ')' : ''}</td>
          <td><strong>${c.animal?.nome || 'Desconhecido'}</strong><br><span style="color:#64748b;font-size:10px;">${c.animal?.especie || '-'} • ${c.animal?.sexo || '-'} • ${c.animal ? (c.animal.temTutor ? 'Com Tutor' : 'Interno') : 'Sem vínculo'}</span></td>
          <td><strong>${c.tipoCirurgia || 'Não informado'}</strong></td>
          <td>${vetName}</td>
          <td><strong>${c.status}</strong></td>
          <td>${obsText}</td>
        </tr>
      `;
    }).join('');

    return `
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Relatório SISBEM (${isResumido ? 'Resumido Quantitativo' : 'Analítico'}) - ${periodBadge}</title>
        <style>
          body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; color: #0f172a; padding: 32px; margin: 0; background: #ffffff; font-size: 13.5px; }
          .no-print { background: #f8fafc; border: 1px solid #cbd5e1; padding: 12px 20px; border-radius: 8px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; }
          .header { border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; }
          .title { font-size: 22px; font-weight: 900; text-transform: uppercase; margin: 0; color: #0f172a; tracking: -0.02em; }
          .subtitle { font-size: 15.5px; font-weight: 800; color: #0f766e; margin: 3px 0; }
          .meta { font-size: 13px; color: #64748b; font-weight: 500; }
          .badge-box { text-align: right; border-left: 2px solid #cbd5e1; padding-left: 16px; }
          .period-info { background: #f8fafc; border: 1px solid #e2e8f0; padding: 12px; border-radius: 8px; font-size: 13px; margin-bottom: 20px; display: flex; justify-content: space-between; font-weight: 600; }
          .cards { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 24px; }
          .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; background: #fafafa; }
          .card-title { font-size: 12px; font-weight: 800; text-transform: uppercase; color: #64748b; }
          .card-value { font-size: 24px; font-weight: 900; color: #0f172a; margin: 2px 0; }
          .card-sub { font-size: 11.5px; color: #475569; font-weight: 600; }
          h3 { font-size: 14px; font-weight: 800; text-transform: uppercase; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; margin-top: 24px; margin-bottom: 10px; letter-spacing: 0.05em; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; font-size: 13px; }
          th { background: #f1f5f9; font-weight: 800; text-transform: uppercase; color: #334155; font-size: 12.5px; }
          .text-right { text-align: right; }
          .font-bold { font-weight: 700; }
          .signatures { margin-top: 60px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; text-align: center; font-size: 13px; page-break-inside: avoid; }
          .line { border-top: 1px solid #0f172a; margin-bottom: 6px; width: 80%; margin-left: auto; margin-right: auto; }
          @media print {
            .no-print { display: none !important; }
            body { padding: 0; font-size: 13.5px; }
          }
        </style>
      </head>
      <body>
        <div class="no-print">
          <span style="font-weight:bold;font-size:14px;color:#334155;">📄 Documento Oficial Gerado - Relatório ${isResumido ? 'Resumido de Serviços' : 'Analítico'}</span>
          <div>
            <button onclick="window.print()" style="background:#0f766e;color:white;border:none;padding:9px 18px;border-radius:6px;font-weight:bold;font-size:13px;cursor:pointer;margin-right:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);">🖨️ Imprimir / Salvar em PDF</button>
            <button onclick="window.close()" style="background:#e2e8f0;color:#0f172a;border:none;padding:9px 16px;border-radius:6px;font-weight:bold;font-size:13px;cursor:pointer;">Fechar</button>
          </div>
        </div>

        <div class="header">
          <div>
            <h1 class="title">PREFEITURA MUNICIPAL DE POUSO ALEGRE</h1>
            <div class="subtitle">SUPERINTENDÊNCIA DE BEM-ESTAR ANIMAL - SISBEM</div>
            <div class="meta">Sistema Integrado de Gestão e Prontuários Veterinários</div>
          </div>
          <div class="badge-box">
            <div style="font-size:12.5px;font-weight:bold;color:#0f766e;text-transform:uppercase;">${isResumido ? 'RELATÓRIO RESUMIDO (QUANTIDADES)' : 'RELATÓRIO ANALÍTICO COMPLETO'}</div>
            <div style="font-size:16px;font-weight:900;color:#0f172a;">${periodBadge}</div>
            <div style="font-size:12px;color:#64748b;">Emissão: ${currentDate}</div>
          </div>
        </div>

        <div class="period-info">
          <span><strong>Período Analisado:</strong> ${periodDescription}</span>
          <span><strong>Modelo:</strong> ${isResumido ? 'Sintético (Quantidades de Serviços)' : 'Analítico (Discriminado)'}</span>
          <span><strong>Emitido por:</strong> ${currentUser?.name || 'Administrador'}</span>
        </div>

        <div class="cards">
          <div class="card">
            <div class="card-title">Acolhimentos</div>
            <div class="card-value">${metrics.totalEntradas}</div>
            <div class="card-sub">🐕 ${metrics.caesEntradas} Cães • 🐈 ${metrics.gatosEntradas} Gatos</div>
          </div>
          <div class="card" style="background:#fdf2f8;border-color:#fbcfe8;">
            <div class="card-title" style="color:#9d174d;">Castrações Realizadas</div>
            <div class="card-value" style="color:#831843;">${metrics.totalCastracoesRealizadas}</div>
            <div class="card-sub" style="color:#9d174d;">🏠 ${metrics.castracoesInternos} Internos • 👤 ${metrics.castracoesExternos} Externos</div>
          </div>
          <div class="card">
            <div class="card-title">Atendimentos Vet</div>
            <div class="card-value">${metrics.totalAtendimentos}</div>
            <div class="card-sub">🏠 ${metrics.atendimentosInternos} Int. • 👤 ${metrics.atendimentosExternos} Ext. • 🐾 ${metrics.animaisUnicosAtendidos} únicos</div>
          </div>
          <div class="card">
            <div class="card-title">Adoções e Saídas</div>
            <div class="card-value">${metrics.adocoesNoPeriodo + metrics.solturasNoPeriodo}</div>
            <div class="card-sub">❤️ ${metrics.adocoesNoPeriodo} Adoções • 🌿 ${metrics.solturasNoPeriodo} Solturas</div>
          </div>
          <div class="card">
            <div class="card-title">Óbitos Registrados</div>
            <div class="card-value">${metrics.obitosNoPeriodo}</div>
            <div class="card-sub">${metrics.totalEntradas > 0 ? Math.round((metrics.obitosNoPeriodo / metrics.totalEntradas) * 100) : 0}% das entradas</div>
          </div>
        </div>

        <h3>Quadro Sintético - Quantitativo Consolidado de Serviços</h3>
        <table>
          <thead>
            <tr>
              <th>Categoria de Serviço / Indicador Operacional</th>
              <th class="text-right">Quantidade Prestada</th>
              <th class="text-right">Proporção / Detalhe</th>
            </tr>
          </thead>
          <tbody>
            <tr style="background:#f8fafc;"><td colspan="3"><strong>1. Serviço de Resgate e Acolhimento Animal</strong></td></tr>
            <tr>
              <td>Total de Animais Resgatados / Acolhidos</td>
              <td class="text-right font-bold">${serviceCounts.totalResgates}</td>
              <td class="text-right font-bold">100%</td>
            </tr>
            <tr>
              <td>↳ Espécie Canina (Cães)</td>
              <td class="text-right font-bold">${serviceCounts.caesResgatados}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.caesResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
            </tr>
            <tr>
              <td>↳ Espécie Felina (Gatos)</td>
              <td class="text-right font-bold">${serviceCounts.gatosResgatados}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.gatosResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
            </tr>
            <tr>
              <td>↳ Outras Espécies</td>
              <td class="text-right font-bold">${serviceCounts.outrosResgatados}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.outrosResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
            </tr>
            <tr>
              <td>↳ Resgates Realizados pela Equipe SAMUVET</td>
              <td class="text-right font-bold">${serviceCounts.samuvetResgates}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.samuvetResgates/serviceCounts.totalResgates)*100) : 0}% dos resgates</td>
            </tr>
            <tr>
              <td>↳ Porte Pequeno / Porte Médio / Porte Grande</td>
              <td class="text-right font-bold">${serviceCounts.portePequeno} / ${serviceCounts.porteMedio} / ${serviceCounts.porteGrande}</td>
              <td class="text-right">Acolhidos no período</td>
            </tr>

            <tr style="background:#fdf2f8;"><td colspan="3"><strong style="color:#831843;">2. Programa de Esterilização Cirúrgica e Castrações</strong></td></tr>
            <tr>
              <td><strong style="color:#831843;">Total de Castrações Realizadas no Período</strong></td>
              <td class="text-right font-bold" style="color:#831843;font-size:14px;">${serviceCounts.totalCastracoesRealizadas}</td>
              <td class="text-right font-bold" style="color:#831843;">100% das castrações</td>
            </tr>
            <tr>
              <td style="padding-left:20px;">↳ Castrações de Animais Internos (Sem Tutor)</td>
              <td class="text-right font-bold">${serviceCounts.castracoesInternos}</td>
              <td class="text-right">${serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesInternos / serviceCounts.totalCastracoesRealizadas) * 100) : 0}%</td>
            </tr>
            <tr>
              <td style="padding-left:20px;">↳ Castrações de Animais Externos (Com Tutor)</td>
              <td class="text-right font-bold">${serviceCounts.castracoesExternos}</td>
              <td class="text-right">${serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesExternos / serviceCounts.totalCastracoesRealizadas) * 100) : 0}%</td>
            </tr>
            <tr>
              <td>Outras Cirurgias Realizadas</td>
              <td class="text-right font-bold">${serviceCounts.outrasCirurgiasRealizadas}</td>
              <td class="text-right">Procedimentos Gerais</td>
            </tr>
            <tr>
              <td><strong>Total Geral de Procedimentos Cirúrgicos Realizados</strong></td>
              <td class="text-right font-bold">${serviceCounts.totalCirurgiasRealizadas}</td>
              <td class="text-right font-bold">Agendadas: ${serviceCounts.cirurgiasAgendadas} • Canceladas: ${serviceCounts.cirurgiasCanceladas}</td>
            </tr>

            <tr style="background:#f8fafc;"><td colspan="3"><strong>3. Serviços Clínicos Veterinários</strong></td></tr>
            <tr>
              <td>Total de Atendimentos Veterinários Realizados</td>
              <td class="text-right font-bold">${serviceCounts.totalAtendimentos}</td>
              <td class="text-right font-bold">100% dos atendimentos</td>
            </tr>
            <tr>
              <td>Animais Únicos Atendidos no Período</td>
              <td class="text-right font-bold">${serviceCounts.animaisUnicosAtendidos}</td>
              <td class="text-right">Pacientes distintos</td>
            </tr>
            <tr>
              <td>↳ Atendimentos a Animais Internos (Sem Tutor / Centro de Controle)</td>
              <td class="text-right font-bold">${serviceCounts.atendimentosInternos}</td>
              <td class="text-right">${serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosInternos/serviceCounts.totalAtendimentos)*100) : 0}%</td>
            </tr>
            <tr>
              <td>↳ Atendimentos a Animais Externos (Com Tutor / Particular)</td>
              <td class="text-right font-bold">${serviceCounts.atendimentosExternos}</td>
              <td class="text-right">${serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosExternos/serviceCounts.totalAtendimentos)*100) : 0}%</td>
            </tr>
            ${serviceCounts.atendimentosInstitucionais > 0 ? `
            <tr>
              <td>↳ Encaminhamentos Institucionais (ONG / Órgão Público — informativo)</td>
              <td class="text-right font-bold">${serviceCounts.atendimentosInstitucionais}</td>
              <td class="text-right">Identificação separada</td>
            </tr>
            ` : ''}
            ${serviceCounts.atendimentosSemVinculo > 0 ? `
            <tr>
              <td>↳ Registros Sem Vínculo de Animal</td>
              <td class="text-right font-bold">${serviceCounts.atendimentosSemVinculo}</td>
              <td class="text-right">Não classificados</td>
            </tr>
            ` : ''}
            <tr style="background:#f1f5f9;"><td colspan="3"><em>Quantitativo por Resumo de Diagnóstico / Suspeita Preenchida (Contagem por Atendimento)</em></td></tr>
            ${Object.entries(serviceCounts.diagnosticoCounts).map(([diagName, count]: [string, number]) => `
              <tr>
                <td style="padding-left:20px;">↳ ${diagName}</td>
                <td class="text-right font-bold">${count}</td>
                <td class="text-right">${serviceCounts.totalAtendimentos > 0 ? Math.round((Number(count) / serviceCounts.totalAtendimentos) * 100) : 0}%</td>
              </tr>
            `).join('')}

            <tr style="background:#f8fafc;"><td colspan="3"><strong>4. Destinação e Desfechos Operacionais</strong></td></tr>
            <tr>
              <td>Adoções Responsáveis Concluídas</td>
              <td class="text-right font-bold">${serviceCounts.adocoes}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.adocoes/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
            </tr>
            <tr>
              <td>Solturas e Devoluções Executadas</td>
              <td class="text-right font-bold">${serviceCounts.solturas}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.solturas/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
            </tr>
            <tr>
              <td>Altas Clínicas (Atendimentos Ambulatoriais Concluídos)</td>
              <td class="text-right font-bold">${serviceCounts.altasClinicas}</td>
              <td class="text-right">${serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.altasClinicas/serviceCounts.totalAtendimentos)*100) : 0}% dos atendimentos</td>
            </tr>
            <tr>
              <td>Altas de Internação (Saídas de Acomodação/Baia)</td>
              <td class="text-right font-bold">${serviceCounts.altasInternacao}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.altasInternacao/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
            </tr>
            <tr>
              <td>Total de Óbitos Registrados no Período</td>
              <td class="text-right font-bold">${serviceCounts.obitos}</td>
              <td class="text-right">${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.obitos/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
            </tr>
            <tr>
              <td style="padding-left:20px;">↳ Óbitos Naturais</td>
              <td class="text-right font-bold">${serviceCounts.obitosNatural}</td>
              <td class="text-right">${serviceCounts.obitos > 0 ? Math.round((serviceCounts.obitosNatural/serviceCounts.obitos)*100) : 0}% dos óbitos</td>
            </tr>
            <tr>
              <td style="padding-left:20px;">↳ Eutanásias / Óbitos Induzidos</td>
              <td class="text-right font-bold">${serviceCounts.obitosEutanasia}</td>
              <td class="text-right">${serviceCounts.obitos > 0 ? Math.round((serviceCounts.obitosEutanasia/serviceCounts.obitos)*100) : 0}% dos óbitos</td>
            </tr>

            ${!isResumido ? `
            <tr style="background:#f8fafc;"><td colspan="3"><strong>5. Gestão de Acomodações e Manejo de Baias</strong></td></tr>
            <tr>
              <td>Total de Movimentações em Baias no Período</td>
              <td class="text-right font-bold">${serviceCounts.totalAcomodacoes}</td>
              <td class="text-right">${serviceCounts.animaisUnicosInternados} animais únicos</td>
            </tr>
            <tr>
              <td>↳ Entradas / Novas Internações no Período</td>
              <td class="text-right font-bold">${serviceCounts.novasInternacoes}</td>
              <td class="text-right">Registros iniciados</td>
            </tr>
            <tr>
              <td>↳ Ocupações Ainda Ativas deste Recorte</td>
              <td class="text-right font-bold">${serviceCounts.acomodacoesAtivas}</td>
              <td class="text-right">Em curso</td>
            </tr>
            <tr>
              <td>↳ Liberações / Saídas Efetuadas no Período</td>
              <td class="text-right font-bold">${serviceCounts.acomodacoesLiberadas}</td>
              <td class="text-right">Concluídas</td>
            </tr>
            ` : ''}
          </tbody>
        </table>

        ${!isResumido ? `
          <h3>1. Listagem Discriminada de Animais Acolhidos (${acolhidosAnimals.length})</h3>
          <table>
            <thead>
              <tr>
                <th>Animal</th>
                <th>Espécie / Porte</th>
                <th>Origem</th>
                <th>Data Resgate</th>
                <th>Solicitante</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${animalsRows || '<tr><td colspan="6" style="text-align:center;color:#94a3b8;">Nenhum registro no período.</td></tr>'}
            </tbody>
          </table>

          <h3>2. Cirurgias e Castrações (${filteredCirurgias.length})</h3>
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Animal</th>
                <th>Procedimento Cirúrgico</th>
                <th>Cirurgião Veterinário</th>
                <th>Status</th>
                <th>Observações</th>
              </tr>
            </thead>
            <tbody>
              ${cirurgiasRows || '<tr><td colspan="6" style="text-align:center;color:#94a3b8;">Nenhum registro cirúrgico no período.</td></tr>'}
            </tbody>
          </table>

          <h3>3. Atendimentos Veterinários (${filteredRecords.length})</h3>
          
          <div style="margin-bottom:12px;background:#f8fafc;padding:10px;border:1px solid #cbd5e1;border-radius:6px;">
            <div style="font-size:11px;font-weight:bold;color:#0f172a;margin-bottom:6px;">Quantitativo por Resumo do Diagnóstico / Suspeita Preenchida (Total de ${filteredRecords.length} atendimentos):</div>
            <table style="width:100%;font-size:10px;border-collapse:collapse;background:#ffffff;">
              <thead>
                <tr style="background:#e2e8f0;text-align:left;">
                  <th style="padding:4px 6px;border:1px solid #cbd5e1;">Suspeita / Diagnóstico</th>
                  <th style="padding:4px 6px;border:1px solid #cbd5e1;text-align:right;">Qtd. Atendimentos</th>
                  <th style="padding:4px 6px;border:1px solid #cbd5e1;text-align:right;">% do Total</th>
                </tr>
              </thead>
              <tbody>
                ${Object.entries(serviceCounts.diagnosticoCounts).map(([diagName, cnt]: [string, number]) => `
                  <tr>
                    <td style="padding:4px 6px;border:1px solid #e2e8f0;"><strong>${diagName}</strong></td>
                    <td style="padding:4px 6px;border:1px solid #e2e8f0;text-align:right;font-weight:bold;">${cnt}</td>
                    <td style="padding:4px 6px;border:1px solid #e2e8f0;text-align:right;">${serviceCounts.totalAtendimentos > 0 ? Math.round((Number(cnt) / serviceCounts.totalAtendimentos) * 100) : 0}%</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <table>
            <thead>
              <tr>
                <th>Data/Hora</th>
                <th>Animal</th>
                <th>Anamnese / Queixa</th>
                <th>Diagnóstico / Procedimento</th>
                <th>Status Recomendado</th>
              </tr>
            </thead>
            <tbody>
              ${recordsRows || '<tr><td colspan="5" style="text-align:center;color:#94a3b8;">Nenhum atendimento no período.</td></tr>'}
            </tbody>
          </table>

          <h3>4. Histórico de Saídas e Desfechos (${filteredOutcomes.length})</h3>
          <table>
            <thead>
              <tr>
                <th>Data/Hora</th>
                <th>Animal</th>
                <th>Status Anterior</th>
                <th>Novo Status</th>
                <th>Responsável</th>
              </tr>
            </thead>
            <tbody>
              ${logsRows || '<tr><td colspan="5" style="text-align:center;color:#94a3b8;">Nenhuma saída no período.</td></tr>'}
            </tbody>
          </table>

          <h3>5. Ocupação de Baias (${filteredOccupations.length})</h3>
          <table>
            <thead>
              <tr>
                <th>Baia / Acomodação</th>
                <th>Animal</th>
                <th>Entrada</th>
                <th>Saída</th>
                <th>Justificativa</th>
              </tr>
            </thead>
            <tbody>
              ${occRows || '<tr><td colspan="5" style="text-align:center;color:#94a3b8;">Nenhuma movimentação de baia.</td></tr>'}
            </tbody>
          </table>
        ` : ''}

        <div class="signatures">
          <div>
            <div class="line"></div>
            <strong>Médico Veterinário Responsável</strong><br>
            <span style="font-size:11.5px;color:#64748b;">CRMV / Registro Técnico</span>
          </div>
          <div>
            <div class="line"></div>
            <strong>Coordenador do Centro de Bem-Estar Animal</strong><br>
            <span style="font-size:11.5px;color:#64748b;">Superintendência do SISBEM</span>
          </div>
        </div>
      </body>
      </html>
    `;
  };

  // Função para acionar a impressão oficial
  const handlePrint = () => {
    // 1. Assegurar foco na janela ativa
    window.focus();

    // 2. Tentar abrir janela popup isolada para impressão limpa
    try {
      const printWindow = window.open('', '_blank', 'width=1000,height=850');
      if (printWindow) {
        printWindow.document.write(getPrintHTML());
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => {
          printWindow.print();
        }, 300);
        return;
      }
    } catch (e) {
      console.warn('Incapaz de abrir pop-up de impressão, exibindo modal no app:', e);
    }

    // 3. Caso pop-ups sejam bloqueados pelo navegador, ativa a modal de pré-visualização de impressão
    setShowPrintModal(true);
  };

  // Executar impressão direta do navegador
  const handleDirectPrint = () => {
    window.focus();
    setTimeout(() => {
      window.print();
    }, 100);
  };

  // Função para exportar dados em formato CSV
  const handleExportCSV = () => {
    const BOM = '\uFEFF';
    let csvContent = '';
    const isResumido = reportFormat === 'RESUMIDO';

    // Cabeçalho do CSV
    csvContent += `RELATÓRIO TÉCNICO SISBEM - BEM-ESTAR ANIMAL (${isResumido ? 'RESUMIDO QUANTITATIVO' : 'ANALÍTICO COMPLETO'})\n`;
    csvContent += `PERÍODO,${periodDescription}\n`;
    csvContent += `GERADO EM,${formatSpDateTime(new Date())}\n`;
    csvContent += `RESPONSÁVEL,${currentUser?.name || 'Sistema SISBEM'}\n\n`;

    // Resumo de Indicadores e Quantidades de Serviços
    csvContent += `QUANTITATIVO DE SERVIÇOS PRESTADOS NO PERÍODO\n`;
    csvContent += `Serviço / Indicador Operacional,Quantidade Prestada,Proporção / Detalhes\n`;
    csvContent += `Total de Resgates e Acolhimentos,${serviceCounts.totalResgates},100%\n`;
    csvContent += `Resgates de Cães (Canina),${serviceCounts.caesResgatados},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.caesResgatados/serviceCounts.totalResgates)*100) : 0}%\n`;
    csvContent += `Resgates de Gatos (Felina),${serviceCounts.gatosResgatados},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.gatosResgatados/serviceCounts.totalResgates)*100) : 0}%\n`;
    csvContent += `Resgates Outras Espécies,${serviceCounts.outrosResgatados},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.outrosResgatados/serviceCounts.totalResgates)*100) : 0}%\n`;
    csvContent += `Resgates Efetuados via SAMUVET,${serviceCounts.samuvetResgates},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.samuvetResgates/serviceCounts.totalResgates)*100) : 0}%\n`;
    csvContent += `Animais Porte Pequeno / Médio / Grande,${serviceCounts.portePequeno} / ${serviceCounts.porteMedio} / ${serviceCounts.porteGrande},Distribuídos\n`;
    csvContent += `Total de Castrações Realizadas no Período,${serviceCounts.totalCastracoesRealizadas},100% das castrações\n`;
    csvContent += `Castrações em Animais Internos (Sem Tutor),${serviceCounts.castracoesInternos},${serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesInternos/serviceCounts.totalCastracoesRealizadas)*100) : 0}%\n`;
    csvContent += `Castrações em Animais Externos (Com Tutor),${serviceCounts.castracoesExternos},${serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesExternos/serviceCounts.totalCastracoesRealizadas)*100) : 0}%\n`;
    csvContent += `Outras Cirurgias Realizadas,${serviceCounts.outrasCirurgiasRealizadas},-\n`;
    csvContent += `Total de Procedimentos Cirúrgicos Realizados,${serviceCounts.totalCirurgiasRealizadas},Agendadas: ${serviceCounts.cirurgiasAgendadas} | Canceladas: ${serviceCounts.cirurgiasCanceladas}\n`;
    csvContent += `Total de Atendimentos Veterinários,${serviceCounts.totalAtendimentos},100%\n`;
    csvContent += `Animais Únicos Atendidos,${serviceCounts.animaisUnicosAtendidos},Pacientes distintos\n`;
    csvContent += `Atendimentos a Animais Internos,${serviceCounts.atendimentosInternos},${serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosInternos/serviceCounts.totalAtendimentos)*100) : 0}%\n`;
    csvContent += `Atendimentos a Animais Externos,${serviceCounts.atendimentosExternos},${serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosExternos/serviceCounts.totalAtendimentos)*100) : 0}%\n`;
    csvContent += `Adoções Concluídas,${serviceCounts.adocoes},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.adocoes/serviceCounts.totalResgates)*100) : 0}%\n`;
    csvContent += `Solturas e Devoluções Executadas,${serviceCounts.solturas},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.solturas/serviceCounts.totalResgates)*100) : 0}%\n`;
    csvContent += `Altas Clínicas (Ambulatoriais Concluídas),${serviceCounts.altasClinicas},${serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.altasClinicas/serviceCounts.totalAtendimentos)*100) : 0}% dos atendimentos\n`;
    csvContent += `Altas de Internação (Saídas de Baia),${serviceCounts.altasInternacao},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.altasInternacao/serviceCounts.totalResgates)*100) : 0}% das entradas\n`;
    csvContent += `Óbitos Registrados,${serviceCounts.obitos},${serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.obitos/serviceCounts.totalResgates)*100) : 0}%\n`;

    if (!isResumido) {
      csvContent += `Total de Movimentações de Baias,${serviceCounts.totalAcomodacoes},${serviceCounts.animaisUnicosInternados} animais únicos\n`;
      csvContent += `Acomodações Ainda Ativas deste Recorte,${serviceCounts.acomodacoesAtivas},-\n\n`;
    } else {
      csvContent += `\n`;
    }

    if (!isResumido) {
      csvContent += `LISTA DE ANIMAIS ACOLHIDOS NO PERÍODO\n`;
      csvContent += `ID,Nome,Espécie,Raça,Porte,Sexo,Origem,Data Resgate,Condição Atual,Local Resgate\n`;
      
      acolhidosAnimals.forEach(a => {
        const origemStr = a.temTutor ? 'Com Tutor (Externo)' : 'Sem Tutor (Interno)';
        const dataStr = formatSpDate(a.dataResgate, '');
        csvContent += `"${a.id}","${a.nome}","${a.especie}","${a.raca || ''}","${a.porte}","${a.sexo}","${origemStr}","${dataStr}","${a.condicao}","${(a.localResgate || '').replace(/"/g, '""')}"\n`;
      });

      csvContent += `\nLISTA DE CIRURGIAS E CASTRAÇÕES NO PERÍODO\n`;
      csvContent += `ID,Data,Horário,Animal,Espécie,Sexo,Origem,Procedimento,Cirurgião,Status,Observações\n`;
      filteredCirurgias.forEach(c => {
        const isRealized = isRealizedSurgeryStatus(c.status);
        const dataStr = formatSpDate(isRealized ? (c.dataRealizacao || c.dataAgendada) : c.dataAgendada, '');
        const origemStr = c.animal ? (c.animal.temTutor ? 'Com Tutor (Externo)' : 'Sem Tutor (Interno)') : 'Sem vínculo';
        const vetName =
          c.realizadaPorNome ||
          c.veterinarioResponsavelNome ||
          (c.veterinarioResponsavelId ? usersById[c.veterinarioResponsavelId]?.name : undefined) ||
          '';
        const obs = (c.observacoesPosOperatorias || c.observacoesPreOperatorias || c.motivoCancelamento || '').replace(/"/g, '""');
        csvContent += `"${c.id}","${dataStr}","${c.horario || ''}","${c.animal?.nome || ''}","${c.animal?.especie || ''}","${c.animal?.sexo || ''}","${origemStr}","${c.tipoCirurgia || ''}","${vetName}","${c.status}","${obs}"\n`;
      });
    }

    const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `SISBEM-Relatorio-${reportFormat}-${periodType}-${format(new Date(), 'yyyyMMdd-HHmm')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-8 animate-in fade-in pb-16">
      
      {/* CABEÇALHO EXCLUSIVO PARA IMPRESSÃO (Mostrado apenas ao imprimir via @media print) */}
      <div className="hidden print:block mb-8 border-b-2 border-slate-900 pb-6 print-header">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-black text-slate-900 uppercase tracking-tight">PREFEITURA MUNICIPAL DE POUSO ALEGRE</h1>
            <h2 className="text-lg font-bold text-teal-800">SUPERINTENDÊNCIA DE BEM-ESTAR ANIMAL - SISBEM</h2>
            <p className="text-sm text-slate-600 font-medium">Sistema Integrado de Gestão e Prontuários Veterinários</p>
          </div>
          <div className="text-right border-l-2 border-slate-300 pl-4">
            <div className="text-xs font-bold text-slate-500 uppercase">Documento Oficial</div>
            <div className="text-base font-black text-slate-900">{periodBadge}</div>
            <div className="text-xs text-slate-600">Emissão: {formatSpDateTime(new Date())}</div>
          </div>
        </div>
        <div className="mt-4 bg-slate-100 p-3 rounded-lg border border-slate-300 flex justify-between items-center text-sm font-semibold">
          <span><strong>Período Analisado:</strong> {periodDescription}</span>
          <span><strong>Emitido por:</strong> {currentUser?.name || 'Administrador'}</span>
        </div>
      </div>

      {/* CABEÇALHO DA TELA DE GERENCIAMENTO (Oculto na impressão) */}
      <div className="no-print flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-teal-600 text-white rounded-xl shadow-md">
              <FileText size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Emissão de Relatórios Gerenciais</h2>
              <p className="text-sm text-slate-500">Consulta oficial direta ao banco Supabase no fuso horário institucional (America/Sao_Paulo).</p>
            </div>
          </div>
        </div>

        {/* Botões de Ação */}
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <button
            onClick={() => loadOfficialData(true)}
            disabled={isLoading}
            className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-50 hover:bg-teal-100 disabled:opacity-50 text-teal-800 font-bold rounded-xl border border-teal-200 transition-all text-sm shadow-sm"
            title="Recarregar dados oficiais diretamente do Supabase"
          >
            <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} /> Atualizar Dados Oficiais
          </button>
          <button
            onClick={() => setShowPrintModal(true)}
            disabled={isLoading}
            className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 font-bold rounded-xl border border-slate-300 transition-all text-sm shadow-sm"
            title="Pré-visualizar documento oficial completo antes de imprimir"
          >
            <Eye size={18} /> Pré-visualizar
          </button>
          <button
            onClick={handleExportCSV}
            disabled={isLoading}
            className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 font-bold rounded-xl border border-slate-300 transition-all text-sm shadow-sm"
            title="Exportar planilha completa em CSV / Excel"
          >
            <Download size={18} /> Exportar CSV
          </button>
          <button
            onClick={handlePrint}
            disabled={isLoading}
            className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-6 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-extrabold rounded-xl shadow-md transition-all text-sm"
          >
            <Printer size={18} /> Imprimir / PDF
          </button>
        </div>
      </div>

      {/* PAINEL DE FILTROS DE PERÍODO E FREQUÊNCIA (Oculto na impressão) */}
      <div className="no-print bg-white p-6 rounded-2xl shadow-sm border border-slate-200 space-y-6">
        
        {/* 1. Seleção do Tipo de Frequência */}
        <div>
          <label className="text-xs font-black text-slate-500 uppercase tracking-wider block mb-3">1. Selecione a Frequência do Relatório</label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { id: 'DIARIO', label: 'Diário', desc: 'Dia específico' },
              { id: 'SEMANAL', label: 'Semanal', desc: 'Semana completa' },
              { id: 'MENSAL', label: 'Mensal', desc: 'Mês/Ano completo' },
              { id: 'ANUAL', label: 'Anual', desc: 'Ano de exercício' },
              { id: 'PERSONALIZADO', label: 'Personalizado', desc: 'Intervalo customizado' },
            ].map(type => (
              <button
                key={type.id}
                onClick={() => setPeriodType(type.id as PeriodType)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  periodType === type.id
                    ? 'border-teal-600 bg-teal-50/60 ring-2 ring-teal-500 text-teal-900 font-extrabold shadow-sm'
                    : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100 text-slate-700'
                }`}
              >
                <div className="text-sm font-bold flex items-center justify-between">
                  {type.label}
                  {periodType === type.id && <CheckCircle2 size={16} className="text-teal-600 shrink-0" />}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">{type.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* 2. Seleção do Modelo do Relatório (Resumido vs Analítico) */}
        <div>
          <label className="text-xs font-black text-slate-500 uppercase tracking-wider block mb-3">2. Selecione o Modelo do Relatório</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              onClick={() => setReportFormat('RESUMIDO')}
              className={`p-4 rounded-xl border text-left transition-all flex items-start justify-between ${
                reportFormat === 'RESUMIDO'
                  ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-500 text-teal-900 shadow-sm'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100 text-slate-700'
              }`}
            >
              <div className="space-y-1 pr-3">
                <div className="text-sm font-extrabold flex items-center gap-2">
                  <BarChart2 size={18} className="text-teal-600 shrink-0" />
                  Relatório Resumido (Quantidades de Serviços)
                </div>
                <p className="text-xs text-slate-600 font-medium leading-relaxed">
                  Sintético: apresenta apenas os totais consolidados e contagens numéricas de acolhimentos, consultas, procedimentos, cirurgias e desfechos. Ideal para balanços executivos.
                </p>
              </div>
              {reportFormat === 'RESUMIDO' && <CheckCircle2 size={18} className="text-teal-600 shrink-0 mt-0.5" />}
            </button>

            <button
              onClick={() => setReportFormat('ANALITICO')}
              className={`p-4 rounded-xl border text-left transition-all flex items-start justify-between ${
                reportFormat === 'ANALITICO'
                  ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-500 text-teal-900 shadow-sm'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100 text-slate-700'
              }`}
            >
              <div className="space-y-1 pr-3">
                <div className="text-sm font-extrabold flex items-center gap-2">
                  <FileText size={18} className="text-teal-600 shrink-0" />
                  Relatório Analítico (Detalhado com Tabelas)
                </div>
                <p className="text-xs text-slate-600 font-medium leading-relaxed">
                  Completo: inclui o quadro sintético de quantidades mais a listagem nominal discriminada de animais resgatados, atendimentos médicos e movimentação de baias.
                </p>
              </div>
              {reportFormat === 'ANALITICO' && <CheckCircle2 size={18} className="text-teal-600 shrink-0 mt-0.5" />}
            </button>
          </div>
        </div>

        {/* Parâmetros do Período Selecionado */}
        <div className="bg-slate-50 p-5 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-6 items-end">
          
          {/* Opções conforme o Período Escolhido */}
          {periodType === 'DIARIO' && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 block">Data do Relatório *</label>
              <input
                type="date"
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
                className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
              />
            </div>
          )}

          {periodType === 'SEMANAL' && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 block">Selecione um Dia da Semana *</label>
              <input
                type="date"
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
                className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
              />
            </div>
          )}

          {periodType === 'MENSAL' && (
            <>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 block">Mês Referência *</label>
                <select
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(Number(e.target.value))}
                  className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
                >
                  {['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'].map((m, idx) => (
                    <option key={idx} value={idx}>{m}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 block">Ano *</label>
                <select
                  value={selectedYear}
                  onChange={e => setSelectedYear(Number(e.target.value))}
                  className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
                >
                  {[2024, 2025, 2026, 2027, 2028].map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </>
          )}

          {periodType === 'ANUAL' && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 block">Ano de Exercício *</label>
              <select
                value={selectedYear}
                onChange={e => setSelectedYear(Number(e.target.value))}
                className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
              >
                {[2024, 2025, 2026, 2027, 2028].map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          )}

          {periodType === 'PERSONALIZADO' && (
            <>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 block">Data Inicial *</label>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={e => setCustomStartDate(e.target.value)}
                  className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 block">Data Final *</label>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={e => setCustomEndDate(e.target.value)}
                  className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
                />
              </div>
            </>
          )}

          {/* Filtros Secundários: Espécie e Origem */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700 block">Filtrar por Espécie</label>
            <select
              value={filterEspecie}
              onChange={e => setFilterEspecie(e.target.value)}
              className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
            >
              <option value="TODOS">Todas as Espécies</option>
              <option value={Especie.CAO}>Cães (Canina)</option>
              <option value={Especie.GATO}>Gatos (Felina)</option>
              <option value={Especie.OUTRO}>Outros</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700 block">Filtrar por Origem</label>
            <select
              value={filterOrigem}
              onChange={e => setFilterOrigem(e.target.value)}
              className="w-full px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800"
            >
              <option value="TODOS">Todas as Origens</option>
              <option value="INTERNO">Internos (Sem Tutor / Centro)</option>
              <option value="EXTERNO">Externos (Com Tutor / Particular)</option>
            </select>
          </div>
        </div>

        {/* Resumo visual do Período Ativo */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-teal-50 border border-teal-200 text-teal-900 p-4 rounded-xl">
          <div className="flex items-center gap-3">
            <Calendar size={20} className="text-teal-600 shrink-0" />
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-teal-700">Período Configurado: </span>
              <span className="text-sm font-bold">{periodDescription}</span>
            </div>
          </div>
          <div className="text-xs font-extrabold px-3 py-1 bg-teal-600 text-white rounded-lg shadow-sm">
            {reportFormat === 'RESUMIDO' ? '📊 Modelo Resumido (Somente Quantidades)' : '📋 Modelo Analítico (Discriminado)'}
          </div>
        </div>
      </div>

      {/* ESTADO DE CARREGAMENTO / ERRO / NOTAS METODOLÓGICAS */}
      {isLoading && (
        <div className="no-print bg-white border border-teal-200 rounded-2xl p-6 flex items-center justify-center gap-3 text-teal-800 font-bold shadow-sm">
          <Loader2 size={20} className="animate-spin text-teal-600" />
          <span>Consultando registros oficiais no Supabase para {periodBadge}...</span>
        </div>
      )}

      {loadError && !isLoading && (
        <div className="no-print bg-red-50 border border-red-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-red-900">
          <div className="flex items-start gap-3">
            <AlertCircle size={20} className="text-red-600 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-extrabold">Falha ao carregar dados oficiais do Supabase</div>
              <div className="text-red-700 mt-0.5">{loadError}</div>
            </div>
          </div>
          <button
            onClick={() => loadOfficialData(true)}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-all"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {reportData && reportData.limitations.length > 0 && (
        <div className="no-print bg-amber-50/80 border border-amber-200 rounded-2xl p-4 space-y-1.5 text-amber-950">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-800">
            <AlertCircle size={15} className="text-amber-600 shrink-0" />
            Nota de Transparência e Dados Históricos
          </div>
          <ul className="list-disc pl-5 text-xs text-amber-900 space-y-1">
            {reportData.limitations.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {/* CARDS DE RESUMO DE INDICADORES (Impresso e em tela) */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5 print:grid-cols-5">
        
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm print-card space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-black text-slate-400 uppercase tracking-wider">Acolhimentos</span>
            <div className="p-2 bg-teal-100 text-teal-800 rounded-lg no-print"><Dog size={18} /></div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">{metrics.totalEntradas}</div>
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5 flex-wrap">
            <span>🐕 {metrics.caesEntradas} cães</span> • <span>🐈 {metrics.gatosEntradas} gatos</span>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-pink-200 shadow-sm print-card space-y-2 bg-gradient-to-br from-white to-pink-50/40">
          <div className="flex justify-between items-start">
            <span className="text-xs font-black text-pink-700 uppercase tracking-wider">Castrações Realizadas</span>
            <div className="p-2 bg-pink-100 text-pink-800 rounded-lg no-print"><Scissors size={18} /></div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-pink-950">{metrics.totalCastracoesRealizadas}</div>
          <div className="text-[11px] font-semibold text-pink-800 flex items-center gap-1.5 flex-wrap">
            <span>🏠 {metrics.castracoesInternos} internos</span> • <span>👤 {metrics.castracoesExternos} externos</span>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm print-card space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-black text-slate-400 uppercase tracking-wider">Atendimentos Vet</span>
            <div className="p-2 bg-blue-100 text-blue-800 rounded-lg no-print"><Stethoscope size={18} /></div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">{metrics.totalAtendimentos}</div>
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5 flex-wrap">
            <span>🏠 {metrics.atendimentosInternos} internos</span> • <span>👤 {metrics.atendimentosExternos} ext.</span> • <span>🐾 {metrics.animaisUnicosAtendidos} únicos</span>
            {metrics.atendimentosSemVinculo > 0 && (
              <span className="text-amber-700">• ⚠️ {metrics.atendimentosSemVinculo} sem vínculo</span>
            )}
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm print-card space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-black text-slate-400 uppercase tracking-wider">Adoções e Saídas</span>
            <div className="p-2 bg-emerald-100 text-emerald-800 rounded-lg no-print"><Heart size={18} /></div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">{metrics.adocoesNoPeriodo + metrics.solturasNoPeriodo}</div>
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5 flex-wrap">
            <span>❤️ {metrics.adocoesNoPeriodo} adoções</span> • <span>🌿 {metrics.solturasNoPeriodo} solturas</span>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm print-card space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-black text-slate-400 uppercase tracking-wider">Óbitos Totais</span>
            <div className="p-2 bg-slate-200 text-slate-800 rounded-lg no-print"><Skull size={18} /></div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">{metrics.obitosNoPeriodo}</div>
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5 flex-wrap">
            <span>🌿 {metrics.obitosNaturalNoPeriodo} Nat.</span> • <span>✝️ {metrics.obitosEutanasiaNoPeriodo} Eut.</span>
          </div>
        </div>

      </div>

      {/* SELETOR DE ABAS PARA NAVEGAÇÃO ANALÍTICA (Oculto na Impressão e quando formato é Resumido) */}
      {reportFormat === 'ANALITICO' && (
        <div className="no-print border-b border-slate-200 flex flex-wrap gap-2">
          {[
            { id: 'RESUMO', label: 'Estatísticas Gerais', count: null },
            { id: 'ANIMAIS', label: 'Animais Acolhidos', count: acolhidosAnimals.length },
            { id: 'CIRURGIAS', label: 'Cirurgias e Castrações', count: filteredCirurgias.length },
            { id: 'ATENDIMENTOS', label: 'Atendimentos Médicos', count: filteredRecords.length },
            { id: 'DESFECHOS', label: 'Histórico de Saídas', count: filteredOutcomes.length },
            { id: 'ACOMODACOES', label: 'Acomodações e Baias', count: filteredOccupations.length },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as TabType)}
              className={`px-5 py-3 font-bold text-sm border-b-2 transition-all flex items-center gap-2 ${
                activeTab === tab.id
                  ? 'border-teal-600 text-teal-700 bg-teal-50/40 font-extrabold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {tab.label}
              {tab.count !== null && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                  activeTab === tab.id ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-700'
                }`}>{tab.count}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* PAINEL PRINCIPAL DE EXIBIÇÃO DO RELATÓRIO */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden print-card">
        
        {/* VISUALIZAÇÃO DO RELATÓRIO RESUMIDO (QUANTIDADES DE SERVIÇOS) */}
        {reportFormat === 'RESUMIDO' && (
          <div className="p-6 space-y-8">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-200">
              <div>
                <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <BarChart2 className="text-teal-600" size={22} />
                  Relatório Resumido - Quantitativo Consolidado de Serviços
                </h3>
                <p className="text-xs text-slate-500 mt-1">Totalização de atendimentos, procedimentos, cirurgias e acolhimentos prestados no período.</p>
              </div>
              <span className="text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1.5 rounded-lg">
                Sintético Executivo
              </span>
            </div>

            {/* Quadro Sintético de Quantidades */}
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="bg-slate-900 text-white px-4 py-3 font-bold text-xs uppercase tracking-wider flex justify-between items-center">
                <span>Indicadores e Quantidades de Serviços Prestados</span>
                <span className="text-[10px] text-slate-400 font-normal">{periodBadge}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-[10px] font-black uppercase tracking-wider text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3 text-left">Categoria de Serviço / Indicador Operacional</th>
                      <th className="p-3 text-right">Quantidade Prestada</th>
                      <th className="p-3 text-right">Proporção / Detalhe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {/* 1. Resgate e Acolhimento */}
                    <tr className="bg-teal-50/50">
                      <td colSpan={3} className="p-3 font-extrabold text-teal-900 uppercase tracking-wide text-[11px]">
                        1. Serviço de Resgate e Acolhimento Animal
                      </td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-slate-900">Total de Animais Resgatados / Acolhidos</td>
                      <td className="p-3 font-black text-right text-slate-900 text-sm">{serviceCounts.totalResgates}</td>
                      <td className="p-3 font-bold text-right text-teal-700">100% dos acolhimentos</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Espécie Canina (Cães)</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.caesResgatados}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.caesResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Espécie Felina (Gatos)</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.gatosResgatados}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.gatosResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Outras Espécies</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.outrosResgatados}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.outrosResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-amber-800 font-semibold">↳ Resgates Efetuados via Equipe SAMUVET</td>
                      <td className="p-3 font-bold text-right text-amber-800">{serviceCounts.samuvetResgates}</td>
                      <td className="p-3 text-right text-amber-800 font-semibold">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.samuvetResgates/serviceCounts.totalResgates)*100) : 0}% dos resgates</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Distribuição por Porte (Pequeno / Médio / Grande)</td>
                      <td className="p-3 font-bold text-right text-slate-800">{serviceCounts.portePequeno} / {serviceCounts.porteMedio} / {serviceCounts.porteGrande}</td>
                      <td className="p-3 text-right text-slate-500">Animais classificados</td>
                    </tr>

                    {/* 2. Programa de Esterilização Cirúrgica e Castrações */}
                    <tr className="bg-pink-50/70 border-t border-pink-200">
                      <td colSpan={3} className="p-3 font-extrabold text-pink-900 uppercase tracking-wide text-[11px] flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <Scissors size={14} className="text-pink-600" />
                          2. Programa de Esterilização Cirúrgica e Castrações
                        </span>
                        <span className="text-[10px] font-bold text-pink-700 bg-pink-100 px-2 py-0.5 rounded-full">
                          {serviceCounts.totalCastracoesRealizadas} castrações concluídas
                        </span>
                      </td>
                    </tr>
                    <tr className="bg-pink-50/30">
                      <td className="p-3 font-black text-pink-950">Total de Castrações Realizadas no Período</td>
                      <td className="p-3 font-black text-right text-pink-950 text-base">{serviceCounts.totalCastracoesRealizadas}</td>
                      <td className="p-3 font-bold text-right text-pink-700">100% das castrações</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-700 font-medium">↳ Castrações de Animais Internos (Sem Tutor)</td>
                      <td className="p-3 font-bold text-right text-teal-800">{serviceCounts.castracoesInternos}</td>
                      <td className="p-3 text-right text-teal-700">{serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesInternos / serviceCounts.totalCastracoesRealizadas) * 100) : 0}%</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-700 font-medium">↳ Castrações de Animais Externos (Com Tutor)</td>
                      <td className="p-3 font-bold text-right text-indigo-700">{serviceCounts.castracoesExternos}</td>
                      <td className="p-3 text-right text-indigo-700">{serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesExternos / serviceCounts.totalCastracoesRealizadas) * 100) : 0}%</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-700 font-medium">↳ Outras Cirurgias Realizadas</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.outrasCirurgiasRealizadas}</td>
                      <td className="p-3 text-right text-slate-500">Procedimentos Gerais</td>
                    </tr>
                    <tr className="bg-slate-50">
                      <td className="p-3 font-bold text-slate-900">Total Geral de Cirurgias Realizadas</td>
                      <td className="p-3 font-black text-right text-slate-900 text-sm">{serviceCounts.totalCirurgiasRealizadas}</td>
                      <td className="p-3 font-bold text-right text-slate-700">100% das realizadas</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Cirurgias Agendadas / Em Preparo no Período</td>
                      <td className="p-3 font-bold text-right text-amber-700">{serviceCounts.cirurgiasAgendadas}</td>
                      <td className="p-3 text-right text-slate-500">Fila cirúrgica</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Cirurgias Canceladas no Período</td>
                      <td className="p-3 font-bold text-right text-slate-600">{serviceCounts.cirurgiasCanceladas}</td>
                      <td className="p-3 text-right text-slate-400">Excluídas das realizadas</td>
                    </tr>

                    {/* 3. Serviços Clínicos Veterinários */}
                    <tr className="bg-blue-50/50">
                      <td colSpan={3} className="p-3 font-extrabold text-blue-900 uppercase tracking-wide text-[11px]">
                        3. Serviços Clínicos Veterinários
                      </td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-slate-900">Total de Atendimentos Veterinários Realizados</td>
                      <td className="p-3 font-black text-right text-blue-900 text-sm">{serviceCounts.totalAtendimentos}</td>
                      <td className="p-3 font-bold text-right text-blue-700">100% dos atendimentos</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-700 font-semibold">↳ Animais Únicos Atendidos no Período</td>
                      <td className="p-3 font-bold text-right text-blue-800">{serviceCounts.animaisUnicosAtendidos}</td>
                      <td className="p-3 text-right text-slate-500">Pacientes distintos</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Atendimentos a Animais Internos (Sem Tutor / Centro de Controle)</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.atendimentosInternos}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosInternos/serviceCounts.totalAtendimentos)*100) : 0}%</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Atendimentos a Animais Externos (Com Tutor / Particular)</td>
                      <td className="p-3 font-bold text-right text-indigo-700">{serviceCounts.atendimentosExternos}</td>
                      <td className="p-3 text-right text-indigo-700">{serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosExternos/serviceCounts.totalAtendimentos)*100) : 0}%</td>
                    </tr>
                    {serviceCounts.atendimentosInstitucionais > 0 && (
                      <tr>
                        <td className="p-3 pl-6 text-slate-600">↳ Encaminhamentos Institucionais (ONG / Órgão Público — conforme vínculo)</td>
                        <td className="p-3 font-bold text-right text-slate-700">{serviceCounts.atendimentosInstitucionais}</td>
                        <td className="p-3 text-right text-slate-500">Solicitante institucional</td>
                      </tr>
                    )}
                    {serviceCounts.atendimentosSemVinculo > 0 && (
                      <tr>
                        <td className="p-3 pl-6 text-amber-800 font-semibold">↳ Atendimentos Sem Vínculo de Animal (Não classificados)</td>
                        <td className="p-3 font-bold text-right text-amber-800">{serviceCounts.atendimentosSemVinculo}</td>
                        <td className="p-3 text-right text-amber-700">Sem tutor/animal</td>
                      </tr>
                    )}
                    <tr className="bg-slate-100/80">
                      <td colSpan={3} className="p-2.5 pl-6 font-bold text-slate-700 text-[10px] uppercase tracking-wider">
                        ↳ Quantitativo por Resumo do Diagnóstico / Suspeita Preenchida (Por Atendimento)
                      </td>
                    </tr>
                    {Object.entries(serviceCounts.diagnosticoCounts).map(([diagName, count]: [string, number]) => {
                      const percent = serviceCounts.totalAtendimentos > 0 ? Math.round((Number(count) / serviceCounts.totalAtendimentos) * 100) : 0;
                      return (
                        <tr key={diagName} className="hover:bg-slate-50">
                          <td className="p-2.5 pl-10 text-slate-600 text-xs">
                            ↳ {diagName}
                          </td>
                          <td className="p-2.5 font-bold text-right text-slate-900 text-xs">
                            {count}
                          </td>
                          <td className="p-2.5 text-right text-slate-500 text-xs">
                            {percent}%
                          </td>
                        </tr>
                      );
                    })}

                    {/* 4. Destinação e Saídas */}
                    <tr className="bg-emerald-50/50">
                      <td colSpan={3} className="p-3 font-extrabold text-emerald-900 uppercase tracking-wide text-[11px]">
                        4. Destinação e Desfechos Operacionais
                      </td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-slate-900">Adoções Responsáveis Concluídas</td>
                      <td className="p-3 font-black text-right text-emerald-700 text-sm">{serviceCounts.adocoes}</td>
                      <td className="p-3 font-bold text-right text-emerald-700">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.adocoes/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Solturas e Devoluções Executadas</td>
                      <td className="p-3 font-bold text-right text-teal-700">{serviceCounts.solturas}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.solturas/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Altas Clínicas (Atendimentos Ambulatoriais Concluídos)</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.altasClinicas}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.altasClinicas/serviceCounts.totalAtendimentos)*100) : 0}% dos atendimentos</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Altas de Internação (Saídas Efetivas de Baia/Acomodação)</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.altasInternacao}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.altasInternacao/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                    </tr>
                    <tr>
                      <td className="p-3 font-bold text-slate-900">Total de Óbitos Registrados no Período</td>
                      <td className="p-3 font-black text-right text-slate-900 text-sm">{serviceCounts.obitos}</td>
                      <td className="p-3 font-bold text-right text-slate-600">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.obitos/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Óbitos Naturais</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.obitosNatural}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.obitos > 0 ? Math.round((serviceCounts.obitosNatural/serviceCounts.obitos)*100) : 0}% dos óbitos</td>
                    </tr>
                    <tr>
                      <td className="p-3 pl-6 text-slate-600">↳ Eutanásias / Óbitos Induzidos</td>
                      <td className="p-3 font-bold text-right text-slate-900">{serviceCounts.obitosEutanasia}</td>
                      <td className="p-3 text-right text-slate-500">{serviceCounts.obitos > 0 ? Math.round((serviceCounts.obitosEutanasia/serviceCounts.obitos)*100) : 0}% dos óbitos</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
        
        {/* VISUALIZAÇÃO DO RELATÓRIO ANALÍTICO (DETALHADO POR TABAS) */}
        {reportFormat === 'ANALITICO' && activeTab === 'RESUMO' && (
          <div className="p-6 space-y-8">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 mb-4 flex items-center gap-2">
                <BarChart2 className="text-teal-600" size={20} />
                Detalhamento dos Indicadores Operacionais
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                {/* Tabela de Origem e Espécie */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-100 p-3 font-bold text-xs uppercase tracking-wider text-slate-700 border-b">
                    Detalhamento de Acolhimentos / Entradas
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100 font-medium">
                      <tr>
                        <td className="p-3 text-slate-600">Total de Entradas no Período</td>
                        <td className="p-3 font-bold text-right text-slate-900">{metrics.totalEntradas}</td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Espécie Canina (Cães)</td>
                        <td className="p-3 font-bold text-right text-teal-700">{metrics.caesEntradas}</td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Espécie Felina (Gatos)</td>
                        <td className="p-3 font-bold text-right text-purple-700">{metrics.gatosEntradas}</td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Resgatados por Equipe SAMUVET</td>
                        <td className="p-3 font-bold text-right text-amber-700">{metrics.samuvetResgates}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Tabela de Porte e Procedimentos */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-100 p-3 font-bold text-xs uppercase tracking-wider text-slate-700 border-b">
                    Porte dos Animais & Desfechos
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100 font-medium">
                      <tr>
                        <td className="p-3 text-slate-600">Animais Porte Pequeno</td>
                        <td className="p-3 font-bold text-right text-slate-900">{metrics.portePequeno}</td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Animais Porte Médio</td>
                        <td className="p-3 font-bold text-right text-slate-900">{metrics.porteMedio}</td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Animais Porte Grande</td>
                        <td className="p-3 font-bold text-right text-slate-900">{metrics.porteGrande}</td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Atendimentos Médicos Concluídos</td>
                        <td className="p-3 font-bold text-right text-blue-700">
                          {metrics.totalAtendimentos} <span className="text-[10px] font-medium text-slate-500">({metrics.animaisUnicosAtendidos} únicos)</span>
                        </td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Altas Clínicas / Altas de Internação</td>
                        <td className="p-3 font-bold text-right text-slate-900">
                          {metrics.altasClinicasNoPeriodo} / {metrics.altasInternacaoNoPeriodo}
                        </td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Adoções Registradas</td>
                        <td className="p-3 font-bold text-right text-emerald-700">{metrics.adocoesNoPeriodo}</td>
                      </tr>
                      <tr>
                        <td className="p-3 text-slate-600">Solturas / Devoluções Executadas</td>
                        <td className="p-3 font-bold text-right text-teal-700">{metrics.solturasNoPeriodo}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

              </div>
            </div>
          </div>
        )}

        {/* ABA: LISTA DE ANIMAIS ACOLHIDOS NO PERÍODO */}
        {activeTab === 'ANIMAIS' && (() => {
          const total = acolhidosAnimals.length;
          const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
          const safePage = Math.min(tablePage, totalPages);
          const pageRows = acolhidosAnimals.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="p-4">Animal</th>
                      <th className="p-4">Espécie / Porte</th>
                      <th className="p-4">Origem</th>
                      <th className="p-4">Data Resgate</th>
                      <th className="p-4">Solicitante</th>
                      <th className="p-4">Status Atual</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {pageRows.map(animal => (
                      <tr key={animal.id} className="hover:bg-slate-50 transition-colors">
                        <td className="p-4 font-bold text-slate-900">
                          <div className="flex items-center gap-2">
                            <span>{animal.nome}</span>
                            {animal.resgateSamuvet && (
                              <span className="bg-amber-100 text-amber-800 text-[9px] px-1.5 py-0.5 rounded font-black">SAMUVET</span>
                            )}
                          </div>
                          <div className="text-[10px] font-normal text-slate-400">{animal.raca || 'Sem raça definida'}</div>
                        </td>
                        <td className="p-4 font-medium text-slate-700">
                          {animal.especie} • {animal.porte} • {animal.sexo}
                        </td>
                        <td className="p-4 font-semibold">
                          {animal.temTutor ? (
                            <span className="text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded text-[10px] font-bold">Com Tutor</span>
                          ) : (
                            <span className="text-teal-700 bg-teal-50 px-2 py-0.5 rounded text-[10px] font-bold">Sem Tutor (Interno)</span>
                          )}
                        </td>
                        <td className="p-4 font-medium text-slate-600">
                          {formatSpDate(animal.dataResgate)}
                        </td>
                        <td className="p-4 font-medium text-slate-600">
                          {animal.solicitanteNome || 'Direto'}
                        </td>
                        <td className="p-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800 border border-slate-200">
                            {animal.condicao}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {total === 0 && (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-400 italic">
                          Nenhum animal acolhido registrado no período selecionado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="no-print px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>Mostrando {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, total)} de {total} animais</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTablePage(Math.max(1, safePage - 1))}
                      disabled={safePage <= 1}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      <ChevronLeft size={14} /> Anterior
                    </button>
                    <span className="font-bold text-slate-800">Página {safePage} de {totalPages}</span>
                    <button
                      onClick={() => setTablePage(Math.min(totalPages, safePage + 1))}
                      disabled={safePage >= totalPages}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      Próxima <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ABA: LISTA DE CIRURGIAS E CASTRAÇÕES NO PERÍODO */}
        {activeTab === 'CIRURGIAS' && (() => {
          const total = filteredCirurgias.length;
          const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
          const safePage = Math.min(tablePage, totalPages);
          const pageRows = filteredCirurgias.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
          return (
            <div className="overflow-x-auto">
              <div className="p-4 bg-pink-50/50 border-b border-pink-100 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-pink-100 text-pink-700 rounded-xl">
                    <Scissors size={20} />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-slate-900 text-sm">Controle de Procedimentos Cirúrgicos e Esterilizações</h4>
                    <p className="text-xs text-slate-500">Mostrando {total} registros no período filtrado</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs flex-wrap">
                  <span className="bg-emerald-100 text-emerald-800 font-bold px-2.5 py-1 rounded-lg">
                    {metrics.totalCastracoesRealizadas} Castrações Concluídas
                  </span>
                  <span className="bg-amber-100 text-amber-800 font-bold px-2.5 py-1 rounded-lg">
                    {metrics.cirurgiasAgendadas} Agendadas / Fila
                  </span>
                  {metrics.cirurgiasCanceladas > 0 && (
                    <span className="bg-slate-200 text-slate-700 font-bold px-2.5 py-1 rounded-lg">
                      {metrics.cirurgiasCanceladas} Canceladas
                    </span>
                  )}
                </div>
              </div>
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="p-4">Data / Horário</th>
                    <th className="p-4">Paciente</th>
                    <th className="p-4">Espécie / Sexo</th>
                    <th className="p-4">Tipo de Cirurgia</th>
                    <th className="p-4">Veterinário Cirurgião</th>
                    <th className="p-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {pageRows.map(cir => {
                    const animal = cir.animal;
                    const isCastracao = isCastrationProcedure(cir.tipoCirurgia);
                    const dateRef = isRealizedSurgeryStatus(cir.status)
                      ? (cir.dataRealizacao || cir.dataAgendada)
                      : cir.dataAgendada;
                    const vetNome =
                      cir.realizadaPorNome ||
                      cir.veterinarioResponsavelNome ||
                      (cir.veterinarioResponsavelId ? usersById[cir.veterinarioResponsavelId]?.name : undefined) ||
                      '-';
                    const obsText = cir.observacoesPosOperatorias || cir.observacoesPreOperatorias || cir.motivoCancelamento;
                    return (
                      <tr key={cir.id} className="hover:bg-slate-50 transition-colors">
                        <td className="p-4 font-semibold text-slate-800">
                          {formatSpDate(dateRef)}
                          {cir.horario && <span className="text-slate-400 font-normal ml-1">às {cir.horario}</span>}
                        </td>
                        <td className="p-4 font-bold text-slate-900">
                          <div className="flex items-center gap-2">
                            <span>{animal?.nome || 'Paciente'}</span>
                            {animal?.numeroMicrochip && (
                              <span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">
                                🏷️ {animal.numeroMicrochip}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-normal text-slate-500">
                            {animal ? (animal.temTutor ? 'Com Tutor (Externo)' : 'Sem Tutor (Interno)') : 'Sem vínculo'}
                          </div>
                        </td>
                        <td className="p-4 font-medium text-slate-700">
                          {animal?.especie || '-'} • {animal?.sexo || '-'} • {animal?.porte || '-'}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-1.5">
                            {isCastracao && <Scissors size={14} className="text-pink-600" />}
                            <span className={`font-bold ${isCastracao ? 'text-pink-900' : 'text-slate-800'}`}>
                              {cir.tipoCirurgia || '-'}
                            </span>
                          </div>
                          {obsText && (
                            <div className="text-[10px] text-slate-400 max-w-xs truncate">{obsText}</div>
                          )}
                        </td>
                        <td className="p-4 font-medium text-slate-700">
                          {vetNome}
                        </td>
                        <td className="p-4">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                            isRealizedSurgeryStatus(cir.status) ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' :
                            isCanceledSurgeryStatus(cir.status) ? 'bg-red-100 text-red-700 border border-red-200' :
                            cir.status === CirurgiaStatus.EM_PREPARO ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                            'bg-blue-100 text-blue-800 border border-blue-200'
                          }`}>
                            {cir.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {total === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400 italic">
                        Nenhum procedimento cirúrgico ou castração registrado no período selecionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {totalPages > 1 && (
                <div className="no-print px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>Mostrando {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, total)} de {total} cirurgias</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTablePage(Math.max(1, safePage - 1))}
                      disabled={safePage <= 1}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      <ChevronLeft size={14} /> Anterior
                    </button>
                    <span className="font-bold text-slate-800">Página {safePage} de {totalPages}</span>
                    <button
                      onClick={() => setTablePage(Math.min(totalPages, safePage + 1))}
                      disabled={safePage >= totalPages}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      Próxima <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ABA: ATENDIMENTOS VETERINÁRIOS */}
        {activeTab === 'ATENDIMENTOS' && (() => {
          const total = filteredRecords.length;
          const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
          const safePage = Math.min(tablePage, totalPages);
          const pageRows = filteredRecords.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
          return (
            <div className="space-y-6">
              {/* Cards quantitativos de suspeita/diagnóstico por atendimento */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-blue-100 text-blue-800 rounded-lg">🩺</span>
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                      Quantitativo por Resumo de Diagnóstico / Suspeita Preenchida
                    </h4>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold text-slate-500 bg-white px-2.5 py-1 rounded-full border border-slate-200 shadow-2xs">
                      Total: <strong className="text-blue-900 font-extrabold">{total}</strong> atendimentos ({serviceCounts.animaisUnicosAtendidos} animais únicos)
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 pt-1">
                  {Object.entries(serviceCounts.diagnosticoCounts).map(([diagName, count]: [string, number]) => {
                    const percent = serviceCounts.totalAtendimentos > 0 ? Math.round((Number(count) / serviceCounts.totalAtendimentos) * 100) : 0;
                    return (
                      <div key={diagName} className="bg-white border border-slate-200 rounded-lg p-2.5 flex flex-col justify-between shadow-2xs">
                        <span className="text-[11px] font-bold text-slate-700 truncate" title={diagName}>{diagName}</span>
                        <div className="flex items-baseline justify-between mt-1">
                          <span className="text-lg font-black text-slate-900">{count}</span>
                          <span className="text-[10px] font-bold text-slate-400">{percent}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="text-[10px] text-slate-500 italic">
                  * Contagem realizada com base no campo Resumo do Diagnóstico de cada atendimento registrado (contando ocorrências por atendimento, além do total de animais únicos atendidos).
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="p-4">Data / Hora</th>
                      <th className="p-4">Animal</th>
                      <th className="p-4">Conduta / Observações</th>
                      <th className="p-4">Diagnóstico</th>
                      <th className="p-4">Status Resultante</th>
                      <th className="p-4">Receitas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {pageRows.map(rec => (
                      <tr key={rec.id} className="hover:bg-slate-50 transition-colors">
                        <td className="p-4 font-bold text-slate-700 whitespace-nowrap">
                          {formatSpDateTime(rec.dataAtendimento)}
                        </td>
                        <td className="p-4 font-bold text-slate-900">
                          <div>{rec.animal?.nome || 'Sem vínculo'}</div>
                          <div className="text-[10px] font-normal text-slate-500">
                            {rec.animal ? (rec.animal.temTutor ? 'Externo (Com Tutor)' : 'Interno (Sem Tutor)') : 'Não classificado'}
                          </div>
                        </td>
                        <td className="p-4 font-medium text-slate-600 max-w-xs truncate">
                          {cleanRecordSummaryText(rec.tratamentoAmbulatorial || rec.observacoesGerais)}
                        </td>
                        <td className="p-4 font-medium text-slate-800 max-w-xs truncate">
                          {rec.diagnosticoClinico || '-'}
                        </td>
                        <td className="p-4 font-bold text-teal-700">
                          {rec.statusResultante || '-'}
                        </td>
                        <td className="p-4 font-medium text-slate-600">
                          {rec.prescriptionsCount} medicamentos
                        </td>
                      </tr>
                    ))}
                    {total === 0 && (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-400 italic">
                          Nenhum atendimento veterinário realizado no período.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="no-print px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>Mostrando {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, total)} de {total} atendimentos</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTablePage(Math.max(1, safePage - 1))}
                      disabled={safePage <= 1}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      <ChevronLeft size={14} /> Anterior
                    </button>
                    <span className="font-bold text-slate-800">Página {safePage} de {totalPages}</span>
                    <button
                      onClick={() => setTablePage(Math.min(totalPages, safePage + 1))}
                      disabled={safePage >= totalPages}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      Próxima <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ABA: HISTÓRICO DE SAÍDAS / DESFECHOS */}
        {activeTab === 'DESFECHOS' && (() => {
          const total = filteredOutcomes.length;
          const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
          const safePage = Math.min(tablePage, totalPages);
          const pageRows = filteredOutcomes.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
          return (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-white p-3 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-black uppercase text-slate-400">Total de Desfechos</div>
                  <div className="text-xl font-black text-slate-900">{serviceCounts.totalDesfechos}</div>
                </div>
                <div className="bg-white p-3 rounded-xl border border-emerald-200">
                  <div className="text-[10px] font-black uppercase text-emerald-600">Adoções / Solturas</div>
                  <div className="text-xl font-black text-emerald-800">{serviceCounts.adocoes + serviceCounts.solturas}</div>
                  <div className="text-[10px] text-slate-500 font-semibold">❤️ {serviceCounts.adocoes} Adoções • 🌿 {serviceCounts.solturas} Solturas</div>
                </div>
                <div className="bg-white p-3 rounded-xl border border-slate-300">
                  <div className="text-[10px] font-black uppercase text-slate-600">Óbitos Totais</div>
                  <div className="text-xl font-black text-slate-900">{serviceCounts.obitos}</div>
                  <div className="text-[10px] text-slate-500 font-semibold">
                    {serviceCounts.totalResgates > 0 ? `${Math.round((serviceCounts.obitos / serviceCounts.totalResgates) * 100)}% das entradas` : '0%'}
                  </div>
                </div>
                <div className="bg-white p-3 rounded-xl border border-slate-300">
                  <div className="text-[10px] font-black uppercase text-slate-600">Classificação dos Óbitos</div>
                  <div className="text-xs font-bold text-slate-800 space-y-0.5 mt-1">
                    <div>🌿 Óbito Natural: <span className="font-black text-slate-900">{serviceCounts.obitosNatural}</span></div>
                    <div>✝️ Eutanásia: <span className="font-black text-slate-900">{serviceCounts.obitosEutanasia}</span></div>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="p-4">Data</th>
                      <th className="p-4">Animal</th>
                      <th className="p-4">Status Anterior</th>
                      <th className="p-4">Novo Status (Desfecho)</th>
                      <th className="p-4">Causa / Detalhamento do Óbito</th>
                      <th className="p-4">Origem / Responsável</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {pageRows.map(log => {
                      const user = log.usuarioId ? usersById[log.usuarioId] : undefined;
                      return (
                        <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                          <td className="p-4 font-bold text-slate-700 whitespace-nowrap">
                            {formatSpDateTime(log.dataAlteracao)}
                          </td>
                          <td className="p-4 font-bold text-slate-900">
                            {log.animalNome}
                          </td>
                          <td className="p-4 font-medium text-slate-500">
                            {log.statusAnterior || '-'}
                          </td>
                          <td className="p-4">
                            <span className={`px-2.5 py-1 rounded font-extrabold text-[10px] uppercase border ${
                              log.statusNovo === AnimalCondicao.ADOTADO ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
                              log.statusNovo === AnimalCondicao.SOLTURA ? 'bg-teal-100 text-teal-800 border-teal-300' :
                              log.statusNovo === AnimalCondicao.OBITO ? 'bg-slate-900 text-white border-slate-900' :
                              'bg-slate-100 text-slate-800 border-slate-300'
                            }`}>
                              {log.statusNovo}
                            </span>
                          </td>
                          <td className="p-4 font-semibold text-slate-700">
                            {log.statusNovo === AnimalCondicao.OBITO ? (log.causaObito || '-') : '-'}
                          </td>
                          <td className="p-4 font-medium text-slate-600">
                            {user?.name || (log.source === 'animal_outcome' ? 'Registro Oficial do Animal' : 'Sistema')}
                          </td>
                        </tr>
                      );
                    })}
                    {total === 0 && (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-400 italic">
                          Nenhum desfecho (adoção, soltura ou óbito) registrado no período.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="no-print px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>Mostrando {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, total)} de {total} desfechos</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTablePage(Math.max(1, safePage - 1))}
                      disabled={safePage <= 1}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      <ChevronLeft size={14} /> Anterior
                    </button>
                    <span className="font-bold text-slate-800">Página {safePage} de {totalPages}</span>
                    <button
                      onClick={() => setTablePage(Math.min(totalPages, safePage + 1))}
                      disabled={safePage >= totalPages}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      Próxima <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ABA: ACOMODAÇÕES E BAIAS */}
        {activeTab === 'ACOMODACOES' && (() => {
          const total = filteredOccupations.length;
          const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
          const safePage = Math.min(tablePage, totalPages);
          const pageRows = filteredOccupations.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
          return (
            <div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="p-4">Baia / Acomodação</th>
                      <th className="p-4">Animal</th>
                      <th className="p-4">Entrada</th>
                      <th className="p-4">Saída / Liberação</th>
                      <th className="p-4">Justificativa / Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {pageRows.map(occ => (
                      <tr key={occ.id} className="hover:bg-slate-50 transition-colors">
                        <td className="p-4 font-bold text-teal-800">
                          {occ.kennelName}
                        </td>
                        <td className="p-4 font-bold text-slate-900">
                          {occ.animalNome}
                        </td>
                        <td className="p-4 font-medium text-slate-600">
                          {formatSpDateTime(occ.entryDate)}
                        </td>
                        <td className="p-4 font-medium text-slate-600">
                          {occ.exitDate ? formatSpDateTime(occ.exitDate) : <span className="text-emerald-600 font-bold">Ocupado Atualmente</span>}
                        </td>
                        <td className="p-4 font-medium text-slate-500 max-w-xs truncate">
                          {occ.justification || '-'}
                        </td>
                      </tr>
                    ))}
                    {total === 0 && (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-400 italic">
                          Nenhuma alocação ou desalocação de baia registrada no período.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="no-print px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>Mostrando {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, total)} de {total} movimentações</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTablePage(Math.max(1, safePage - 1))}
                      disabled={safePage <= 1}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      <ChevronLeft size={14} /> Anterior
                    </button>
                    <span className="font-bold text-slate-800">Página {safePage} de {totalPages}</span>
                    <button
                      onClick={() => setTablePage(Math.min(totalPages, safePage + 1))}
                      disabled={safePage >= totalPages}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold disabled:opacity-40 flex items-center gap-1"
                    >
                      Próxima <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

      </div>

      {/* RODAPÉ OFICIAL PARA ASSINATURAS (Impresso apenas ao emitir PDF/Impressão) */}
      <div className="hidden print:block mt-16 pt-8 border-t border-slate-400 print-header">
        <div className="grid grid-cols-2 gap-12 text-center text-xs">
          <div className="space-y-8">
            <div className="border-b border-slate-800 w-4/5 mx-auto"></div>
            <div>
              <div className="font-bold text-slate-900">Médico Veterinário Responsável</div>
              <div className="text-[10px] text-slate-600">CRMV / Registro Técnico</div>
            </div>
          </div>
          <div className="space-y-8">
            <div className="border-b border-slate-800 w-4/5 mx-auto"></div>
            <div>
              <div className="font-bold text-slate-900">Coordenador do Centro de Bem-Estar Animal</div>
              <div className="text-[10px] text-slate-600">Superintendência do SISBEM</div>
            </div>
          </div>
        </div>
        <div className="text-center text-[9px] text-slate-400 mt-12">
          Relatório emitido automaticamente via SISBEM - Sistema Integrado de Bem-Estar Animal em {formatSpDateTime(new Date())} (America/Sao_Paulo).
        </div>
      </div>

      {/* MODAL DE PRÉ-VISUALIZAÇÃO DE IMPRESSÃO COMPLETA */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex justify-center items-start overflow-y-auto p-4 sm:p-6 no-print">
          <div className="bg-slate-100 rounded-2xl shadow-2xl w-full max-w-5xl border border-slate-300 my-8 overflow-hidden animate-in zoom-in-95">
            
            {/* Barra de Ações Superior do Modal */}
            <div className="bg-slate-900 text-white px-6 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800 sticky top-0 z-10">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-600 rounded-lg">
                  <FileCheck size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-white">Pré-visualização Oficial do Documento</h3>
                  <p className="text-xs text-slate-400">{periodDescription}</p>
                </div>
              </div>

              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  onClick={handleDirectPrint}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-5 py-2 bg-teal-600 hover:bg-teal-500 text-white font-extrabold rounded-xl text-xs shadow transition-all"
                >
                  <Printer size={16} /> Imprimir Agora / Salvar PDF
                </button>
                <button
                  onClick={() => setShowPrintModal(false)}
                  className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-all"
                  title="Fechar Pré-visualização"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Folha do Documento para Impressão */}
            <div className="p-8 sm:p-12 bg-white m-4 sm:m-8 rounded-xl shadow-md border border-slate-200 text-slate-900 space-y-8 font-sans">
              
              {/* Cabeçalho */}
              <div className="border-b-2 border-slate-900 pb-6 flex justify-between items-start">
                <div>
                  <h1 className="text-xl font-black uppercase text-slate-900 tracking-tight">PREFEITURA MUNICIPAL DE POUSO ALEGRE</h1>
                  <h2 className="text-sm font-bold text-teal-800">SUPERINTENDÊNCIA DE BEM-ESTAR ANIMAL - SISBEM</h2>
                  <p className="text-xs text-slate-500">Sistema Integrado de Gestão e Prontuários Veterinários</p>
                </div>
                <div className="text-right border-l-2 border-slate-300 pl-4">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Documento Oficial</div>
                  <div className="text-sm font-black text-slate-900">{periodBadge}</div>
                  <div className="text-[10px] text-slate-500">Emissão: {formatSpDateTime(new Date())}</div>
                </div>
              </div>

              {/* Informações de Período */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex justify-between text-xs font-semibold text-slate-800">
                <span><strong>Período Analisado:</strong> {periodDescription}</span>
                <span><strong>Emitido por:</strong> {currentUser?.name || 'Administrador'}</span>
              </div>

              {/* Cards de Métricas */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[9px] font-extrabold text-slate-400 uppercase">Acolhimentos</div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">{metrics.totalEntradas}</div>
                  <div className="text-[9px] text-slate-500 font-medium">🐕 {metrics.caesEntradas} • 🐈 {metrics.gatosEntradas}</div>
                </div>
                <div className="p-3 bg-pink-50 border border-pink-200 rounded-xl">
                  <div className="text-[9px] font-extrabold text-pink-700 uppercase">Castrações Concluídas</div>
                  <div className="text-xl font-black text-pink-950 mt-0.5">{metrics.totalCastracoesRealizadas}</div>
                  <div className="text-[9px] text-pink-800 font-medium">🏠 {metrics.castracoesInternos} int. • 👤 {metrics.castracoesExternos} ext.</div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[9px] font-extrabold text-slate-400 uppercase">Atendimentos Vet</div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">{metrics.totalAtendimentos}</div>
                  <div className="text-[9px] text-slate-500 font-medium">🏠 {metrics.atendimentosInternos} • 👤 {metrics.atendimentosExternos} • 🐾 {metrics.animaisUnicosAtendidos} únicos</div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[9px] font-extrabold text-slate-400 uppercase">Adoções / Saídas</div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">{metrics.adocoesNoPeriodo + metrics.solturasNoPeriodo}</div>
                  <div className="text-[9px] text-slate-500 font-medium">❤️ {metrics.adocoesNoPeriodo} • 🌿 {metrics.solturasNoPeriodo}</div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[9px] font-extrabold text-slate-400 uppercase">Óbitos Totais</div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">{metrics.obitosNoPeriodo}</div>
                  <div className="text-[9px] text-slate-500 font-medium">🌿 {metrics.obitosNaturalNoPeriodo} • ✝️ {metrics.obitosEutanasiaNoPeriodo}</div>
                </div>
              </div>

              {/* Conteúdo conforme o Modelo Escolhido (RESUMIDO vs ANALÍTICO) */}
              {reportFormat === 'RESUMIDO' ? (
                <div className="space-y-4">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-2">
                    Quadro Sintético de Quantidades dos Serviços Prestados
                  </h3>
                  <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                    <thead className="bg-slate-100 text-[10px] font-extrabold uppercase text-slate-700">
                      <tr>
                        <th className="p-2 border border-slate-300">Serviço / Indicador Operacional</th>
                        <th className="p-2 border border-slate-300 text-right">Quantidade</th>
                        <th className="p-2 border border-slate-300 text-right">Proporção / Detalhamento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-[11px]">
                      {/* Acolhimentos */}
                      <tr className="bg-slate-100 font-bold">
                        <td colSpan={3} className="p-2 border border-slate-300 text-teal-900">1. RESGATE E ACOLHIMENTO ANIMAL</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 font-bold">Total de Animais Acolhidos</td>
                        <td className="p-2 border border-slate-300 font-black text-right text-sm">{serviceCounts.totalResgates}</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-teal-700">100% dos acolhimentos</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Cães (Caninos)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.caesResgatados}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.caesResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Gatos (Felinos)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.gatosResgatados}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.gatosResgatados/serviceCounts.totalResgates)*100) : 0}%</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Resgates via SAMUVET</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-amber-800">{serviceCounts.samuvetResgates}</td>
                        <td className="p-2 border border-slate-300 text-right text-amber-800 font-semibold">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.samuvetResgates/serviceCounts.totalResgates)*100) : 0}% dos resgates</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Porte (Pequeno / Médio / Grande)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-slate-800">{serviceCounts.portePequeno} / {serviceCounts.porteMedio} / {serviceCounts.porteGrande}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">Acolhidos no período</td>
                      </tr>

                      {/* Castrações */}
                      <tr className="bg-pink-50 font-bold">
                        <td colSpan={3} className="p-2 border border-slate-300 text-pink-900">2. PROGRAMA DE ESTERILIZAÇÃO CIRÚRGICA E CASTRAÇÕES</td>
                      </tr>
                      <tr className="font-semibold">
                        <td className="p-2 border border-slate-300 font-bold text-pink-950">Total de Castrações Realizadas no Período</td>
                        <td className="p-2 border border-slate-300 font-black text-right text-sm text-pink-950">{serviceCounts.totalCastracoesRealizadas}</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-pink-700">100% das castrações</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Castrações de Animais Internos (Sem Tutor)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-teal-800">{serviceCounts.castracoesInternos}</td>
                        <td className="p-2 border border-slate-300 text-right text-teal-700">{serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesInternos/serviceCounts.totalCastracoesRealizadas)*100) : 0}%</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Castrações de Animais Externos (Com Tutor)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-indigo-700">{serviceCounts.castracoesExternos}</td>
                        <td className="p-2 border border-slate-300 text-right text-indigo-700">{serviceCounts.totalCastracoesRealizadas > 0 ? Math.round((serviceCounts.castracoesExternos/serviceCounts.totalCastracoesRealizadas)*100) : 0}%</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Outras Cirurgias Realizadas</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.outrasCirurgiasRealizadas}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">Procedimentos Gerais</td>
                      </tr>
                      <tr className="bg-slate-50">
                        <td className="p-2 border border-slate-300 font-bold">Total Geral de Cirurgias Realizadas</td>
                        <td className="p-2 border border-slate-300 font-bold text-right text-slate-900">{serviceCounts.totalCirurgiasRealizadas}</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-slate-700">100% das realizadas</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Agendadas / Em Preparo | Canceladas</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-slate-700">{serviceCounts.cirurgiasAgendadas} / {serviceCounts.cirurgiasCanceladas}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">Fila cirúrgica / Canceladas</td>
                      </tr>

                      {/* Atendimentos */}
                      <tr className="bg-slate-100 font-bold">
                        <td colSpan={3} className="p-2 border border-slate-300 text-blue-900">3. SERVIÇOS CLÍNICOS VETERINÁRIOS</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 font-bold">Total de Atendimentos Veterinários</td>
                        <td className="p-2 border border-slate-300 font-black text-right text-sm text-blue-900">{serviceCounts.totalAtendimentos}</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-blue-700">100% dos atendimentos</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Animais Únicos Atendidos no Período</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-blue-800">{serviceCounts.animaisUnicosAtendidos}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">Pacientes distintos</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Atendimentos a Animais Internos (Sem Tutor)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.atendimentosInternos}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosInternos/serviceCounts.totalAtendimentos)*100) : 0}%</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Atendimentos a Animais Externos (Com Tutor)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-indigo-700">{serviceCounts.atendimentosExternos}</td>
                        <td className="p-2 border border-slate-300 text-right text-indigo-700">{serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.atendimentosExternos/serviceCounts.totalAtendimentos)*100) : 0}%</td>
                      </tr>
                      {serviceCounts.atendimentosInstitucionais > 0 && (
                        <tr>
                          <td className="p-2 border border-slate-300 pl-4">↳ Encaminhamentos Institucionais (ONG / Órgão Público)</td>
                          <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.atendimentosInstitucionais}</td>
                          <td className="p-2 border border-slate-300 text-right text-slate-600">Solicitante institucional</td>
                        </tr>
                      )}
                      {serviceCounts.atendimentosSemVinculo > 0 && (
                        <tr>
                          <td className="p-2 border border-slate-300 pl-4 text-amber-800">↳ Atendimentos Sem Vínculo de Animal</td>
                          <td className="p-2 border border-slate-300 text-right font-bold text-amber-800">{serviceCounts.atendimentosSemVinculo}</td>
                          <td className="p-2 border border-slate-300 text-right text-amber-700">Não classificados</td>
                        </tr>
                      )}
                      <tr className="bg-slate-50 font-semibold text-[10px] uppercase">
                        <td colSpan={3} className="p-1.5 pl-4 border border-slate-300 text-slate-700">
                          ↳ Quantitativo por Resumo de Diagnóstico / Suspeita Preenchida (Por Atendimento)
                        </td>
                      </tr>
                      {Object.entries(serviceCounts.diagnosticoCounts).map(([diagName, count]: [string, number]) => (
                        <tr key={diagName}>
                          <td className="p-1.5 pl-6 border border-slate-300 text-slate-700">↳ {diagName}</td>
                          <td className="p-1.5 border border-slate-300 text-right font-bold text-slate-900">{count}</td>
                          <td className="p-1.5 border border-slate-300 text-right text-slate-600">
                            {serviceCounts.totalAtendimentos > 0 ? Math.round((Number(count) / serviceCounts.totalAtendimentos) * 100) : 0}%
                          </td>
                        </tr>
                      ))}

                      {/* Desfechos */}
                      <tr className="bg-slate-100 font-bold">
                        <td colSpan={3} className="p-2 border border-slate-300 text-emerald-900">4. DESFECHOS E DESTINAÇÕES</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 font-bold">Adoções Concluídas</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-emerald-700">{serviceCounts.adocoes}</td>
                        <td className="p-2 border border-slate-300 text-right text-emerald-700">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.adocoes/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Solturas e Devoluções</td>
                        <td className="p-2 border border-slate-300 text-right font-bold text-teal-700">{serviceCounts.solturas}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.solturas/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Altas Clínicas (Ambulatoriais)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.altasClinicas}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.totalAtendimentos > 0 ? Math.round((serviceCounts.altasClinicas/serviceCounts.totalAtendimentos)*100) : 0}% dos atendimentos</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Altas de Internação (Saídas de Baia)</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.altasInternacao}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.altasInternacao/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 font-bold">Total de Óbitos Registrados</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.obitos}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.totalResgates > 0 ? Math.round((serviceCounts.obitos/serviceCounts.totalResgates)*100) : 0}% das entradas</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Óbitos Naturais</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.obitosNatural}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.obitos > 0 ? Math.round((serviceCounts.obitosNatural/serviceCounts.obitos)*100) : 0}% dos óbitos</td>
                      </tr>
                      <tr>
                        <td className="p-2 border border-slate-300 pl-4">↳ Eutanásias / Induzidos</td>
                        <td className="p-2 border border-slate-300 text-right font-bold">{serviceCounts.obitosEutanasia}</td>
                        <td className="p-2 border border-slate-300 text-right text-slate-600">{serviceCounts.obitos > 0 ? Math.round((serviceCounts.obitosEutanasia/serviceCounts.obitos)*100) : 0}% dos óbitos</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ) : (
                <>
                  {/* Tabela 1: Animais */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-2">
                      1. Animais Acolhidos / Resgatados no Período ({acolhidosAnimals.length})
                    </h3>
                    <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                      <thead className="bg-slate-100 text-[10px] font-extrabold uppercase text-slate-600">
                        <tr>
                          <th className="p-2 border border-slate-200">Animal</th>
                          <th className="p-2 border border-slate-200">Espécie / Porte</th>
                          <th className="p-2 border border-slate-200">Origem</th>
                          <th className="p-2 border border-slate-200">Data Resgate</th>
                          <th className="p-2 border border-slate-200">Solicitante</th>
                          <th className="p-2 border border-slate-200">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-[11px]">
                        {acolhidosAnimals.map(a => (
                          <tr key={a.id}>
                            <td className="p-2 border border-slate-200 font-bold">{a.nome}</td>
                            <td className="p-2 border border-slate-200">{a.especie} • {a.porte}</td>
                            <td className="p-2 border border-slate-200">{a.temTutor ? 'Com Tutor' : 'Sem Tutor (Interno)'}</td>
                            <td className="p-2 border border-slate-200">{formatSpDate(a.dataResgate)}</td>
                            <td className="p-2 border border-slate-200">{a.solicitanteNome || 'Direto'}</td>
                            <td className="p-2 border border-slate-200 font-bold">{a.condicao}</td>
                          </tr>
                        ))}
                        {acolhidosAnimals.length === 0 && (
                          <tr><td colSpan={6} className="p-4 text-center italic text-slate-400">Nenhum registro.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Tabela 2: Cirurgias e Castrações */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-2">
                      2. Cirurgias e Castrações do Período ({filteredCirurgias.length})
                    </h3>
                    <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                      <thead className="bg-slate-100 text-[10px] font-extrabold uppercase text-slate-600">
                        <tr>
                          <th className="p-2 border border-slate-200">Data</th>
                          <th className="p-2 border border-slate-200">Paciente</th>
                          <th className="p-2 border border-slate-200">Espécie / Sexo</th>
                          <th className="p-2 border border-slate-200">Cirurgia</th>
                          <th className="p-2 border border-slate-200">Veterinário</th>
                          <th className="p-2 border border-slate-200">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-[11px]">
                        {filteredCirurgias.map(c => {
                          const animal = c.animal;
                          const dateRef = isRealizedSurgeryStatus(c.status) ? (c.dataRealizacao || c.dataAgendada) : c.dataAgendada;
                          const vetNome =
                            c.realizadaPorNome ||
                            c.veterinarioResponsavelNome ||
                            (c.veterinarioResponsavelId ? usersById[c.veterinarioResponsavelId]?.name : undefined) ||
                            '-';
                          return (
                            <tr key={c.id}>
                              <td className="p-2 border border-slate-200 font-semibold">{formatSpDate(dateRef)}</td>
                              <td className="p-2 border border-slate-200 font-bold">{animal?.nome || 'Paciente'}</td>
                              <td className="p-2 border border-slate-200">{animal?.especie || '-'} • {animal?.sexo || '-'}</td>
                              <td className="p-2 border border-slate-200 font-bold text-pink-900">{c.tipoCirurgia || '-'}</td>
                              <td className="p-2 border border-slate-200">{vetNome}</td>
                              <td className="p-2 border border-slate-200 font-bold">{c.status}</td>
                            </tr>
                          );
                        })}
                        {filteredCirurgias.length === 0 && (
                          <tr><td colSpan={6} className="p-4 text-center italic text-slate-400">Nenhuma cirurgia registrada no período.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Tabela 3: Atendimentos */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-2">
                      3. Atendimentos Veterinários ({filteredRecords.length} atendimentos • {serviceCounts.animaisUnicosAtendidos} animais únicos)
                    </h3>
                    
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-2 mb-3">
                      <div className="text-[11px] font-bold text-slate-800">Quantitativo por Resumo do Diagnóstico / Suspeita Preenchida (Contagem por Atendimento):</div>
                      <table className="w-full text-left border-collapse border border-slate-200 text-[10px] bg-white">
                        <thead className="bg-slate-100 text-slate-700 font-bold uppercase">
                          <tr>
                            <th className="p-1.5 border border-slate-200">Suspeita / Diagnóstico</th>
                            <th className="p-1.5 border border-slate-200 text-right">Qtd. Atendimentos</th>
                            <th className="p-1.5 border border-slate-200 text-right">% do Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.entries(serviceCounts.diagnosticoCounts).map(([diagName, cnt]: [string, number]) => (
                            <tr key={diagName}>
                              <td className="p-1.5 border border-slate-200 font-medium">{diagName}</td>
                              <td className="p-1.5 border border-slate-200 text-right font-bold">{cnt}</td>
                              <td className="p-1.5 border border-slate-200 text-right">
                                {serviceCounts.totalAtendimentos > 0 ? Math.round((Number(cnt) / serviceCounts.totalAtendimentos) * 100) : 0}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                      <thead className="bg-slate-100 text-[10px] font-extrabold uppercase text-slate-600">
                        <tr>
                          <th className="p-2 border border-slate-200">Data/Hora</th>
                          <th className="p-2 border border-slate-200">Animal</th>
                          <th className="p-2 border border-slate-200">Conduta / Observações</th>
                          <th className="p-2 border border-slate-200">Diagnóstico</th>
                          <th className="p-2 border border-slate-200">Status Resultante</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-[11px]">
                        {filteredRecords.map(r => (
                          <tr key={r.id}>
                            <td className="p-2 border border-slate-200 font-semibold">{formatSpDateTime(r.dataAtendimento)}</td>
                            <td className="p-2 border border-slate-200 font-bold">{r.animal?.nome || 'Sem vínculo'}</td>
                            <td className="p-2 border border-slate-200">{cleanRecordSummaryText(r.tratamentoAmbulatorial || r.observacoesGerais)}</td>
                            <td className="p-2 border border-slate-200">{r.diagnosticoClinico || '-'}</td>
                            <td className="p-2 border border-slate-200 font-bold">{r.statusResultante || '-'}</td>
                          </tr>
                        ))}
                        {filteredRecords.length === 0 && (
                          <tr><td colSpan={5} className="p-4 text-center italic text-slate-400">Nenhum atendimento no período.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Tabela 4: Desfechos Oficiais */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-2">
                      4. Histórico de Desfechos e Saídas ({filteredOutcomes.length})
                    </h3>
                    <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                      <thead className="bg-slate-100 text-[10px] font-extrabold uppercase text-slate-600">
                        <tr>
                          <th className="p-2 border border-slate-200">Data</th>
                          <th className="p-2 border border-slate-200">Animal</th>
                          <th className="p-2 border border-slate-200">Status Anterior</th>
                          <th className="p-2 border border-slate-200">Desfecho</th>
                          <th className="p-2 border border-slate-200">Responsável</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-[11px]">
                        {filteredOutcomes.map(l => {
                          const user = l.usuarioId ? usersById[l.usuarioId] : undefined;
                          return (
                            <tr key={l.id}>
                              <td className="p-2 border border-slate-200 font-semibold">{formatSpDateTime(l.dataAlteracao)}</td>
                              <td className="p-2 border border-slate-200 font-bold">{l.animalNome}</td>
                              <td className="p-2 border border-slate-200">{l.statusAnterior || '-'}</td>
                              <td className="p-2 border border-slate-200 font-bold">{l.statusNovo}</td>
                              <td className="p-2 border border-slate-200">{user?.name || (l.source === 'animal_outcome' ? 'Registro Oficial do Animal' : 'Sistema')}</td>
                            </tr>
                          );
                        })}
                        {filteredOutcomes.length === 0 && (
                          <tr><td colSpan={5} className="p-4 text-center italic text-slate-400">Nenhum desfecho registrado no período.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Tabela 5: Acomodações e Baias */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-2">
                      5. Movimentação de Baias e Acomodações ({filteredOccupations.length})
                    </h3>
                    <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                      <thead className="bg-slate-100 text-[10px] font-extrabold uppercase text-slate-600">
                        <tr>
                          <th className="p-2 border border-slate-200">Baia</th>
                          <th className="p-2 border border-slate-200">Animal</th>
                          <th className="p-2 border border-slate-200">Entrada</th>
                          <th className="p-2 border border-slate-200">Saída</th>
                          <th className="p-2 border border-slate-200">Justificativa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-[11px]">
                        {filteredOccupations.map(o => (
                          <tr key={o.id}>
                            <td className="p-2 border border-slate-200 font-bold">{o.kennelName}</td>
                            <td className="p-2 border border-slate-200 font-bold">{o.animalNome}</td>
                            <td className="p-2 border border-slate-200">{formatSpDateTime(o.entryDate)}</td>
                            <td className="p-2 border border-slate-200">{o.exitDate ? formatSpDateTime(o.exitDate) : 'Ocupado Atualmente'}</td>
                            <td className="p-2 border border-slate-200">{o.justification || '-'}</td>
                          </tr>
                        ))}
                        {filteredOccupations.length === 0 && (
                          <tr><td colSpan={5} className="p-4 text-center italic text-slate-400">Nenhuma movimentação de baia no período.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {/* Assinaturas */}
              <div className="pt-16 grid grid-cols-2 gap-12 text-center text-xs">
                <div>
                  <div className="border-b border-slate-900 w-4/5 mx-auto mb-2"></div>
                  <div className="font-bold text-slate-900">Médico Veterinário Responsável</div>
                  <div className="text-[10px] text-slate-500">CRMV / Registro Técnico</div>
                </div>
                <div>
                  <div className="border-b border-slate-900 w-4/5 mx-auto mb-2"></div>
                  <div className="font-bold text-slate-900">Coordenador do Centro de Bem-Estar Animal</div>
                  <div className="text-[10px] text-slate-500">Superintendência do SISBEM</div>
                </div>
              </div>

            </div>

            {/* Rodapé da Modal */}
            <div className="bg-slate-200 px-8 py-4 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs font-semibold text-slate-600 border-t border-slate-300">
              <span>Para salvar em PDF, selecione a opção "Salvar como PDF" na caixa de diálogo de impressão.</span>
              <button
                onClick={handleDirectPrint}
                className="w-full sm:w-auto px-6 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-extrabold rounded-xl shadow transition-all flex items-center justify-center gap-2"
              >
                <Printer size={16} /> Imprimir / PDF
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

export default ReportsPage;
