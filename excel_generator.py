import io
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from datetime import datetime

def get_minutes_late(check_time_str, limit_time_str):
    if not check_time_str or not limit_time_str:
        return 0
    try:
        t_check = datetime.strptime(check_time_str, "%H:%M:%S")
        if len(limit_time_str.split(':')) == 2:
            t_limit = datetime.strptime(limit_time_str, "%H:%M")
        else:
            t_limit = datetime.strptime(limit_time_str, "%H:%M:%S")
        diff_seconds = (t_check - t_limit).total_seconds()
        if diff_seconds > 0:
            return int(diff_seconds // 60)
    except Exception:
        pass
    return 0

def generate_attendance_excel(staff_list, logs_list):
    wb = Workbook()
    
    # -------------------------------------------------------------
    # DISEÑO DE ESTILOS (Colores, Fuentes y Bordes Corporativos)
    # -------------------------------------------------------------
    font_family = "Segoe UI"
    
    # Fuentes
    title_font = Font(name=font_family, size=16, bold=True, color="1F4E79")
    header_font = Font(name=font_family, size=11, bold=True, color="FFFFFF")
    body_font = Font(name=font_family, size=10)
    total_font = Font(name=font_family, size=11, bold=True, color="000000")
    
    # Rellenos (Fills)
    header_fill = PatternFill(start_color="1F4E79", end_color="1F4E79", fill_type="solid")
    zebra_fill = PatternFill(start_color="F2F6FA", end_color="F2F6FA", fill_type="solid")
    total_fill = PatternFill(start_color="E6EDF5", end_color="E6EDF5", fill_type="solid")
    
    # Bordes
    thin_border_side = Side(border_style="thin", color="D3D3D3")
    thin_border = Border(left=thin_border_side, right=thin_border_side, top=thin_border_side, bottom=thin_border_side)
    
    double_bottom_side = Side(border_style="double", color="1F4E79")
    thick_top_side = Side(border_style="thin", color="1F4E79")
    total_border = Border(left=thin_border_side, right=thin_border_side, top=thick_top_side, bottom=double_bottom_side)
    
    # Alineación
    left_align = Alignment(horizontal="left", vertical="center")
    center_align = Alignment(horizontal="center", vertical="center")
    right_align = Alignment(horizontal="right", vertical="center")

    # -------------------------------------------------------------
    # HOJA 1: RESUMEN DE EMPLEADOS
    # -------------------------------------------------------------
    ws1 = wb.active
    ws1.title = "Resumen de Empleados"
    ws1.views.sheetView[0].showGridLines = True
    
    # Título de la Hoja
    ws1["A1"] = "Resumen General de Control de Asistencia"
    ws1["A1"].font = title_font
    ws1.row_dimensions[1].height = 30
    
    # Encabezados
    headers1 = [
        "ID Empleado", 
        "Nombre Completo", 
        "Usuario", 
        "Horario Asignado", 
        "Días Laborales", 
        "Días Trabajados", 
        "Total Horas Trabajadas",
        "Total Atraso"
    ]
    
    ws1.row_dimensions[3].height = 25
    for col_idx, header in enumerate(headers1, start=1):
        cell = ws1.cell(row=3, column=col_idx, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = center_align
        cell.border = thin_border
        
    # Calcular estadísticas agrupadas por usuario para llenar el resumen
    stats = {}
    for staff in staff_list:
        start_2 = staff.get('work_start_time_2')
        end_2 = staff.get('work_end_time_2')
        if start_2 and end_2:
            schedule_str = f"{staff['work_start_time']} a {staff['work_end_time']} / {start_2} a {end_2}"
        else:
            schedule_str = f"{staff['work_start_time']} a {staff['work_end_time']}"
            
        stats[staff['username']] = {
            'id': staff['id'],
            'name': f"{staff['first_name']} {staff['last_name']}",
            'schedule': schedule_str,
            'days_assigned': staff['work_days'] or "No asignado",
            'days_worked': 0,
            'hours_worked': 0.0,
            'minutes_late': 0
        }
        
    for log in logs_list:
        usr = log['username']
        if usr in stats:
            if log.get('check_in'):
                stats[usr]['days_worked'] += 1
                
            # Calcular horas del primer turno
            if log.get('check_in') and log.get('check_out'):
                try:
                    t_in = datetime.strptime(log['check_in'], "%H:%M:%S")
                    t_out = datetime.strptime(log['check_out'], "%H:%M:%S")
                    diff_seconds = (t_out - t_in).total_seconds()
                    if diff_seconds < 0:
                        diff_seconds += 86400
                    stats[usr]['hours_worked'] += round(diff_seconds / 3600.0, 2)
                except ValueError:
                    pass
            # Calcular horas del segundo turno
            if log.get('check_in_2') and log.get('check_out_2'):
                try:
                    t_in_2 = datetime.strptime(log['check_in_2'], "%H:%M:%S")
                    t_out_2 = datetime.strptime(log['check_out_2'], "%H:%M:%S")
                    diff_seconds_2 = (t_out_2 - t_in_2).total_seconds()
                    if diff_seconds_2 < 0:
                        diff_seconds_2 += 86400
                    stats[usr]['hours_worked'] += round(diff_seconds_2 / 3600.0, 2)
                except ValueError:
                    pass
            
            # Calcular minutos de atraso
            if log.get('check_in') and log.get('work_start_time'):
                stats[usr]['minutes_late'] += get_minutes_late(log['check_in'], log['work_start_time'])
            if log.get('check_in_2') and log.get('work_start_time_2'):
                stats[usr]['minutes_late'] += get_minutes_late(log['check_in_2'], log['work_start_time_2'])
                    
    # Insertar Datos de Empleados
    current_row = 4
    for idx, (username, sdata) in enumerate(stats.items()):
        ws1.row_dimensions[current_row].height = 20
        
        late_mins = sdata['minutes_late']
        late_hours = round(late_mins / 60.0, 2)
        late_str = f"{late_mins} min ({late_hours:.2f} h)" if late_mins > 0 else "0 min"
        
        row_values = [
            sdata['id'],
            sdata['name'],
            username,
            sdata['schedule'],
            sdata['days_assigned'],
            sdata['days_worked'],
            sdata['hours_worked'],
            late_str
        ]
        
        for col_idx, val in enumerate(row_values, start=1):
            cell = ws1.cell(row=current_row, column=col_idx, value=val)
            cell.font = body_font
            cell.border = thin_border
            
            # Formatos específicos
            if col_idx in [1, 3]:
                cell.alignment = center_align
            elif col_idx in [2, 4, 5, 8]:
                cell.alignment = left_align
            elif col_idx in [6, 7]:
                cell.alignment = right_align
                if col_idx == 7:
                    cell.number_format = '0.00'
            
            # Cebra
            if idx % 2 != 0:
                cell.fill = zebra_fill
                
        current_row += 1
        
    # Fila de Totales Generales
    ws1.row_dimensions[current_row].height = 22
    total_label_cell = ws1.cell(row=current_row, column=1, value="TOTAL GENERAL")
    total_label_cell.font = total_font
    total_label_cell.fill = total_fill
    total_label_cell.alignment = left_align
    total_label_cell.border = total_border
    
    # Combinar celdas para la etiqueta de Totales (Columnas 1 a 5)
    ws1.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=5)
    for col_idx in range(2, 6):
        ws1.cell(row=current_row, column=col_idx).fill = total_fill
        ws1.cell(row=current_row, column=col_idx).border = total_border
        
    # Fórmula para sumar Días Trabajados
    days_formula = f"=SUM(F4:F{current_row-1})"
    days_cell = ws1.cell(row=current_row, column=6, value=days_formula)
    days_cell.font = total_font
    days_cell.fill = total_fill
    days_cell.alignment = right_align
    days_cell.border = total_border
    
    # Fórmula para sumar Horas Trabajadas
    hours_formula = f"=SUM(G4:G{current_row-1})"
    hours_cell = ws1.cell(row=current_row, column=7, value=hours_formula)
    hours_cell.font = total_font
    hours_cell.fill = total_fill
    hours_cell.alignment = right_align
    hours_cell.number_format = '0.00'
    hours_cell.border = total_border
    
    # Total Atrasos General
    total_late_minutes = sum(s['minutes_late'] for s in stats.values())
    total_late_hours = round(total_late_minutes / 60.0, 2)
    total_late_str = f"{total_late_minutes} min ({total_late_hours:.2f} h)" if total_late_minutes > 0 else "0 min"
    
    late_cell = ws1.cell(row=current_row, column=8, value=total_late_str)
    late_cell.font = total_font
    late_cell.fill = total_fill
    late_cell.alignment = left_align
    late_cell.border = total_border

    # Ajuste automático de columnas
    for col in ws1.columns:
        max_len = 0
        col_letter = get_column_letter(col[0].column)
        for cell in col:
            # Ignorar celdas combinadas secundarias para el cálculo de tamaño
            if cell.coordinate in ws1.merged_cells:
                continue
            if cell.value:
                max_len = max(max_len, len(str(cell.value)))
        ws1.column_dimensions[col_letter].width = max(max_len + 4, 12)

    # -------------------------------------------------------------
    # HOJA 2: DETALLE DE ASISTENCIAS
    # -------------------------------------------------------------
    ws2 = wb.create_sheet(title="Detalle de Asistencias")
    ws2.views.sheetView[0].showGridLines = True
    
    # Título
    ws2["A1"] = "Historial Detallado de Marcaciones"
    ws2["A1"].font = title_font
    ws2.row_dimensions[1].height = 30
    
    # Encabezados
    headers2 = [
        "Fecha", 
        "Colaborador", 
        "Usuario", 
        "Entrada Turno 1", 
        "Salida Turno 1", 
        "Entrada Turno 2", 
        "Salida Turno 2", 
        "Horas Trabajadas (Calculadas)",
        "Minutos de Atraso"
    ]
    
    ws2.row_dimensions[3].height = 25
    for col_idx, header in enumerate(headers2, start=1):
        cell = ws2.cell(row=3, column=col_idx, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = center_align
        cell.border = thin_border
        
    # Insertar registros
    current_row2 = 4
    for idx, log in enumerate(logs_list):
        ws2.row_dimensions[current_row2].height = 20
        
        # Calcular horas individuales para escribir en la fila
        hours_val = 0.0
        if log.get('check_in') and log.get('check_out'):
            try:
                t_in = datetime.strptime(log['check_in'], "%H:%M:%S")
                t_out = datetime.strptime(log['check_out'], "%H:%M:%S")
                diff_seconds = (t_out - t_in).total_seconds()
                if diff_seconds < 0:
                    diff_seconds += 86400
                hours_val += round(diff_seconds / 3600.0, 2)
            except ValueError:
                pass
        if log.get('check_in_2') and log.get('check_out_2'):
            try:
                t_in_2 = datetime.strptime(log['check_in_2'], "%H:%M:%S")
                t_out_2 = datetime.strptime(log['check_out_2'], "%H:%M:%S")
                diff_seconds_2 = (t_out_2 - t_in_2).total_seconds()
                if diff_seconds_2 < 0:
                    diff_seconds_2 += 86400
                hours_val += round(diff_seconds_2 / 3600.0, 2)
            except ValueError:
                pass
                
        # Calcular minutos de atraso en el registro
        delay_mins = 0
        if log.get('check_in') and log.get('work_start_time'):
            delay_mins += get_minutes_late(log['check_in'], log['work_start_time'])
        if log.get('check_in_2') and log.get('work_start_time_2'):
            delay_mins += get_minutes_late(log['check_in_2'], log['work_start_time_2'])
            
        row_values2 = [
            log['date'],
            f"{log['first_name']} {log['last_name']}",
            log['username'],
            log.get('check_in') or "No registrado",
            log.get('check_out') or "No registrado",
            log.get('check_in_2') or "No registrado",
            log.get('check_out_2') or "No registrado",
            hours_val,
            delay_mins
        ]
        
        for col_idx, val in enumerate(row_values2, start=1):
            cell = ws2.cell(row=current_row2, column=col_idx, value=val)
            cell.font = body_font
            cell.border = thin_border
            
            # Formatos específicos
            if col_idx in [1, 4, 5, 6, 7]:
                cell.alignment = center_align
            elif col_idx in [2, 3]:
                cell.alignment = left_align
            elif col_idx in [8, 9]:
                cell.alignment = right_align
                if col_idx == 8:
                    cell.number_format = '0.00'
                else:
                    cell.number_format = '#,##0'
                
            # Cebra
            if idx % 2 != 0:
                cell.fill = zebra_fill
                
        current_row2 += 1
        
    # Fila de Totales de la Hoja 2
    ws2.row_dimensions[current_row2].height = 22
    total_label_cell2 = ws2.cell(row=current_row2, column=1, value="SUMA TOTALES")
    total_label_cell2.font = total_font
    total_label_cell2.fill = total_fill
    total_label_cell2.alignment = left_align
    total_label_cell2.border = total_border
    
    ws2.merge_cells(start_row=current_row2, start_column=1, end_row=current_row2, end_column=7)
    for col_idx in range(2, 8):
        ws2.cell(row=current_row2, column=col_idx).fill = total_fill
        ws2.cell(row=current_row2, column=col_idx).border = total_border
        
    # Fórmula para sumar todas las horas de la hoja 2
    hours_formula2 = f"=SUM(H4:H{current_row2-1})"
    hours_cell2 = ws2.cell(row=current_row2, column=8, value=hours_formula2)
    hours_cell2.font = total_font
    hours_cell2.fill = total_fill
    hours_cell2.alignment = right_align
    hours_cell2.number_format = '0.00'
    hours_cell2.border = total_border
    
    # Fórmula para sumar todos los minutos de atraso de la hoja 2
    late_formula2 = f"=SUM(I4:I{current_row2-1})"
    late_cell2 = ws2.cell(row=current_row2, column=9, value=late_formula2)
    late_cell2.font = total_font
    late_cell2.fill = total_fill
    late_cell2.alignment = right_align
    late_cell2.number_format = '#,##0'
    late_cell2.border = total_border

    # Ajuste automático de columnas Hoja 2
    for col in ws2.columns:
        max_len = 0
        col_letter = get_column_letter(col[0].column)
        for cell in col:
            if cell.coordinate in ws2.merged_cells:
                continue
            if cell.value:
                max_len = max(max_len, len(str(cell.value)))
        ws2.column_dimensions[col_letter].width = max(max_len + 4, 12)
        
    # Guardar en memoria y retornar
    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return output.getvalue()
