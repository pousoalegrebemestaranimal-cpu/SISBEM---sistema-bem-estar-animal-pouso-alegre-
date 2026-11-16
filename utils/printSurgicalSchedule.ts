import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { CirurgiaJoined, CirurgiaStatus, Sexo, User } from '../types';

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateSurgicalScheduleHTML(
  dateStr: string,
  cirurgias: CirurgiaJoined[] = [],
  _vets?: User[]
): string {
  const safeList = Array.isArray(cirurgias) ? cirurgias : [];
  let formattedDate = 'Data não informada';
  try {
    if (dateStr && dateStr.trim()) {
      const parsed = parseISO(dateStr);
      if (!isNaN(parsed.getTime())) {
        formattedDate = format(parsed, "dd/MM/yyyy '—' EEEE", { locale: ptBR });
      } else {
        formattedDate = dateStr;
      }
    }
  } catch {
    formattedDate = dateStr || 'Data não informada';
  }

  const emissionDate = format(new Date(), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
  const ativas = safeList.filter(c => c.status !== CirurgiaStatus.CANCELADA);
  const canceladas = safeList.filter(c => c.status === CirurgiaStatus.CANCELADA);

  return `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8">
      <title>SISBEM - Programação Cirúrgica Diária - ${escapeHtml(dateStr)}</title>
      <style>
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        body {
          font-family: 'Montserrat', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          color: #0f172a;
          background: #ffffff;
          padding: 24px 28px;
          line-height: 1.4;
          font-size: 11px;
        }

        @page {
          size: A4 portrait;
          margin: 12mm 14mm;
        }

        @media print {
          body {
            padding: 0;
            background: #ffffff;
          }
          .no-print {
            display: none !important;
          }
          thead {
            display: table-header-group;
          }
          tr {
            page-break-inside: avoid;
          }
          .section-break-avoid {
            page-break-inside: avoid;
          }
        }

        /* CABEÇALHO INSTITUCIONAL OFICIAL */
        .header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          border-bottom: 2.5px solid #0f172a;
          padding-bottom: 10px;
          margin-bottom: 14px;
        }

        .header-left {
          flex: 1;
        }

        .pref-top {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 2px;
          text-transform: uppercase;
          color: #475569;
        }

        .pref-main {
          font-size: 20px;
          font-weight: 900;
          color: #0f172a;
          line-height: 1.1;
          margin-top: 1px;
          text-transform: uppercase;
        }

        .pref-sub {
          font-size: 11px;
          font-weight: 700;
          color: #0d9488;
          text-transform: uppercase;
          margin-top: 2px;
        }

        .header-right {
          text-align: right;
          min-width: 220px;
        }

        .doc-badge {
          display: inline-block;
          font-size: 11px;
          font-weight: 900;
          text-transform: uppercase;
          background: #0f172a;
          color: #ffffff;
          padding: 4px 10px;
          border-radius: 4px;
          margin-bottom: 4px;
          letter-spacing: 0.5px;
        }

        .meta-text {
          font-size: 10.5px;
          color: #64748b;
          font-weight: 500;
        }

        .meta-text strong {
          color: #1e293b;
        }

        /* BARRA DE IDENTIFICAÇÃO DO DIA */
        .schedule-banner {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: #f1f5f9;
          border: 1px solid #cbd5e1;
          border-left: 5px solid #0d9488;
          padding: 8px 12px;
          border-radius: 4px;
          margin-bottom: 12px;
        }

        .schedule-title {
          font-size: 13px;
          font-weight: 900;
          color: #0f172a;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        .schedule-counts {
          font-size: 11px;
          font-weight: 700;
          color: #334155;
        }

        /* TABELA DE CIRURGIAS A4 */
        table.surgery-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 16px;
        }

        table.surgery-table th {
          background: #0f172a;
          color: #ffffff;
          font-size: 10px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          padding: 6px 8px;
          border: 1px solid #0f172a;
          text-align: left;
        }

        table.surgery-table th.text-center {
          text-align: center;
        }

        table.surgery-table td {
          font-size: 10.5px;
          padding: 6px 8px;
          border: 1px solid #cbd5e1;
          vertical-align: middle;
          color: #1e293b;
        }

        table.surgery-table tr:nth-child(even) td {
          background: #f8fafc;
        }

        .row-cancelled td {
          background: #fff1f2 !important;
          color: #9f1239;
        }

        .badge-status {
          display: inline-block;
          font-size: 8.5px;
          font-weight: 800;
          text-transform: uppercase;
          padding: 2px 6px;
          border-radius: 3px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
        }

        .badge-cancelled {
          background: #ffe4e6;
          color: #9f1239;
          border-color: #fecdd3;
        }

        .badge-done {
          background: #dcfce7;
          color: #166534;
          border-color: #bbf7d0;
        }

        .badge-preop {
          background: #fef3c7;
          color: #92400e;
          border-color: #fde68a;
        }

        .badge-scheduled {
          background: #e0f2fe;
          color: #0369a1;
          border-color: #bae6fd;
        }

        /* BLOCOS DE OBSERVAÇÕES E ANOTAÇÕES */
        .notes-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          margin-top: 14px;
          margin-bottom: 16px;
        }

        .notes-box {
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          padding: 8px 12px;
          background: #fafafa;
          min-height: 85px;
        }

        .notes-box-title {
          font-size: 10px;
          font-weight: 800;
          text-transform: uppercase;
          color: #334155;
          border-bottom: 1px dashed #cbd5e1;
          padding-bottom: 4px;
          margin-bottom: 6px;
        }

        .notes-lines {
          border-bottom: 1px dashed #e2e8f0;
          height: 18px;
        }

        /* ASSINATURAS */
        .signatures-section {
          margin-top: 22px;
          page-break-inside: avoid;
        }

        .sig-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 40px;
          margin-top: 28px;
        }

        .sig-block {
          text-align: center;
        }

        .sig-line {
          border-top: 1.5px solid #0f172a;
          margin-bottom: 4px;
        }

        .sig-name {
          font-size: 11px;
          font-weight: 800;
          color: #0f172a;
          text-transform: uppercase;
        }

        .sig-role {
          font-size: 9.5px;
          color: #64748b;
          font-weight: 600;
        }

        .footer-stamp {
          margin-top: 14px;
          text-align: center;
          font-size: 8.5px;
          color: #94a3b8;
          border-top: 1px solid #e2e8f0;
          padding-top: 6px;
        }
      </style>
    </head>
    <body>

      <!-- CABEÇALHO INSTITUCIONAL -->
      <div class="header">
        <div class="header-left">
          <div class="pref-top">Prefeitura Municipal de Pouso Alegre</div>
          <div class="pref-main">Centro de Bem-Estar Animal</div>
          <div class="pref-sub">Superintendência de Proteção e Cuidado Animal</div>
        </div>
        <div class="header-right">
          <div class="doc-badge">Programação Cirúrgica Diária</div>
          <div class="meta-text">Data Programada: <strong>${formattedDate}</strong></div>
          <div class="meta-text">Emitido em: <strong>${emissionDate}</strong></div>
        </div>
      </div>

      <!-- BANNER DA DATA -->
      <div class="schedule-banner">
        <div class="schedule-title">
          PROGRAMAÇÃO CIRÚRGICA — ${escapeHtml(formattedDate.toUpperCase())}
        </div>
        <div class="schedule-counts">
          Total de Procedimentos: <strong>${safeList.length}</strong> 
          (${ativas.length} ativos${canceladas.length > 0 ? ` • ${canceladas.length} cancelado(s)` : ''})
        </div>
      </div>

      <!-- TABELA OFICIAL DE CIRURGIAS -->
      <table class="surgery-table">
        <thead>
          <tr>
            <th class="text-center" style="width: 28px;">Nº</th>
            <th style="width: 170px;">Animal</th>
            <th style="width: 65px;">Espécie</th>
            <th class="text-center" style="width: 45px;">Sexo</th>
            <th class="text-center" style="width: 65px;">Peso</th>
            <th>Procedimento</th>
            <th style="width: 80px;">Horário</th>
            <th style="width: 140px;">Veterinário</th>
          </tr>
        </thead>
        <tbody>
          ${safeList.length === 0 ? `
            <tr>
              <td colspan="8" style="text-align: center; padding: 20px; color: #64748b; font-style: italic;">
                Nenhum procedimento cirúrgico programado para esta data.
              </td>
            </tr>
          ` : safeList.map((c, index) => {
            const animal = c.animal;
            const isCancelled = c.status === CirurgiaStatus.CANCELADA;
            const isDone = c.status === CirurgiaStatus.REALIZADA;
            const isPreOp = c.status === CirurgiaStatus.EM_PREPARO;

            const pesoStr = animal?.peso 
              ? `${animal.peso} kg` 
              : 'Não inf.';

            const sexoBadge = animal?.sexo === Sexo.MACHO 
              ? 'Macho' 
              : animal?.sexo === Sexo.FEMEA 
              ? 'Fêmea' 
              : 'N/I';

            const datePrefix = c.dataAgendada && dateStr && c.dataAgendada !== dateStr
              ? (() => {
                  try {
                    const p = parseISO(c.dataAgendada);
                    return !isNaN(p.getTime()) ? `${format(p, 'dd/MM/yyyy')} • ` : '';
                  } catch {
                    return '';
                  }
                })()
              : '';

            const horarioDisplay = c.horario 
              ? `${datePrefix}${c.horario} (${c.turno || 'MANHÃ'})` 
              : `${datePrefix}${c.turno || 'MANHÃ'}`;

            const vetDisplay = c.veterinarioResponsavelNome 
              ? c.veterinarioResponsavelNome 
              : 'A Definir';

            const animalOrigem = animal?.temTutor && animal.tutor
              ? `Tutor: ${animal.tutor.nomeCompleto}${animal.tutor.telefone ? ` (${animal.tutor.telefone})` : ''}`
              : `Origem: ${animal?.solicitante?.nomeCompleto || 'Centro de Bem-Estar'}`;

            return `
              <tr class="${isCancelled ? 'row-cancelled' : ''}">
                <td class="text-center" style="font-weight: 800;">${index + 1}</td>
                <td>
                  <strong style="text-transform: uppercase;">${escapeHtml(animal?.nome || 'Não identificado')}</strong>
                  <div style="font-size: 9px; color: #64748b;">
                    ${escapeHtml(animal?.raca || 'SRD')}${animal?.idade ? ` • Idade: ${escapeHtml(animal.idade)}` : ''}
                  </div>
                  <div style="font-size: 8.5px; color: #475569;">
                    ${escapeHtml(animalOrigem)}
                  </div>
                  ${animal?.numeroMicrochip ? `
                    <div style="font-size: 8.5px; color: #0d9488; font-weight: 700;">
                      Microchip: ${escapeHtml(animal.numeroMicrochip)}
                    </div>
                  ` : ''}
                </td>
                <td>${escapeHtml(animal?.especie || 'Cão')}</td>
                <td class="text-center">${escapeHtml(sexoBadge)}</td>
                <td class="text-center" style="font-weight: 700;">${escapeHtml(pesoStr)}</td>
                <td>
                  <strong style="color: #0f172a;">${escapeHtml(c.tipoCirurgia || 'Procedimento Cirúrgico')}</strong>
                  ${c.observacoesPreOperatorias ? `
                    <div style="font-size: 9px; color: #b45309; margin-top: 2px;">
                      <strong>Preparo:</strong> ${escapeHtml(c.observacoesPreOperatorias)}
                    </div>
                  ` : ''}
                  ${isCancelled ? `
                    <div style="font-size: 9px; color: #9f1239; font-weight: 700; margin-top: 2px;">
                      CANCELADA: ${escapeHtml(c.motivoCancelamento || 'Sem motivo registrado')}
                    </div>
                  ` : isDone ? `
                    <div style="font-size: 9px; color: #15803d; font-weight: 700; margin-top: 2px;">
                      CONCLUÍDA
                    </div>
                  ` : isPreOp ? `
                    <div style="font-size: 9px; color: #d97706; font-weight: 700; margin-top: 2px;">
                      EM PRÉ-OPERATÓRIO
                    </div>
                  ` : ''}
                </td>
                <td style="font-weight: 700;">${escapeHtml(horarioDisplay)}</td>
                <td>${escapeHtml(vetDisplay)}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>

      <!-- ESPAÇO PARA OBSERVAÇÕES E ANOTAÇÕES DO CIRURGIÃO -->
      <div class="section-break-avoid">
        <div class="notes-grid">
          <div class="notes-box">
            <div class="notes-box-title">Observações Gerais e Intercorrências Cirúrgicas</div>
            <div class="notes-lines"></div>
            <div class="notes-lines"></div>
            <div class="notes-lines"></div>
          </div>
          <div class="notes-box">
            <div class="notes-box-title">Anotações do Cirurgião / Prescrições Imediatas</div>
            <div class="notes-lines"></div>
            <div class="notes-lines"></div>
            <div class="notes-lines"></div>
          </div>
        </div>

        <!-- ASSINATURAS OFICIAIS -->
        <div class="signatures-section">
          <div class="sig-grid">
            <div class="sig-block">
              <div class="sig-line"></div>
              <div class="sig-name">Assinatura do Médico-Veterinário Responsável</div>
              <div class="sig-role">Médico(a) Veterinário(a) Cirurgião(ã) • CRMV</div>
            </div>
            <div class="sig-block">
              <div class="sig-line"></div>
              <div class="sig-name">Superintendência de Proteção e Cuidado Animal</div>
              <div class="sig-role">Centro de Bem-Estar Animal • Pouso Alegre/MG</div>
            </div>
          </div>
        </div>
      </div>

      <div class="footer-stamp">
        SISBEM — Sistema Integrado de Saúde e Bem-Estar Animal • Município de Pouso Alegre/MG
      </div>

      <script>
        (function() {
          var triggered = false;
          function triggerPrintOnce() {
            if (triggered) return;
            triggered = true;
            try {
              window.focus();
              window.print();
            } catch (err) {
              console.error('Erro na chamada window.print():', err);
            }
          }
          window.onload = function() {
            setTimeout(triggerPrintOnce, 200);
          };
          setTimeout(triggerPrintOnce, 800);
        })();
      </script>
    </body>
    </html>
  `;
}

export function printSurgicalSchedule(
  dateStr: string,
  cirurgias: CirurgiaJoined[],
  vets?: User[]
): boolean {
  const html = generateSurgicalScheduleHTML(dateStr, cirurgias, vets);

  // 1. Método Primário: window.open (mesmo padrão utilizado em Ficha do Animal e Prontuário Clínico)
  try {
    const printWindow = window.open('', '_blank');
    if (printWindow && !printWindow.closed) {
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.focus();
      return true;
    }
  } catch (popupErr) {
    console.warn('Aviso: window.open interceptado ou bloqueado, acionando fallback via iframe:', popupErr);
  }

  // 2. Método Secundário (Fallback): Iframe Off-Screen com dimensões A4 reais
  try {
    const existing = document.getElementById('sisbem-surgical-print-frame');
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }

    const iframe = document.createElement('iframe');
    iframe.id = 'sisbem-surgical-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = '210mm';
    iframe.style.height = '297mm';
    iframe.style.border = '0';
    iframe.style.opacity = '0.01';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      iframe.contentWindow?.focus();

      // Remove apenas após concluir ou após tempo seguro para o diálogo de impressão
      if (iframe.contentWindow) {
        iframe.contentWindow.onafterprint = () => {
          setTimeout(() => {
            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
          }, 500);
        };
      }
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 60000);

      return true;
    }
  } catch (err) {
    console.error('Erro crítico ao disparar impressão:', err);
    alert('Não foi possível acionar a impressão. Verifique se o navegador bloqueou pop-ups do SISBEM.');
    return false;
  }

  return false;
}

// Exporta também com o nome legado para compatibilidade total
export const printSurgicalScheduleSafely = printSurgicalSchedule;


