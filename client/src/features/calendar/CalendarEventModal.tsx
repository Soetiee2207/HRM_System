import React, { useEffect, useState } from 'react';
import { Building2, Check, Globe2, MapPin, Pin, Sparkles } from 'lucide-react';
import { Button, Input, Label, Modal } from '@/components/ui/primitives';
import { TimeInput24h } from '@/components/ui/TimeInput24h';
import { cn } from '@/lib/utils';
import type {
  CalendarEventColor,
  CalendarEventType,
  CompanyCalendarEvent,
  Department,
} from '@/types';
import {
  CALENDAR_STICKERS,
  COLOR_KEYS,
  COLOR_STYLES,
  EVENT_TYPE_LIST,
  EVENT_TYPE_MAP,
  formatEventDateRange,
} from './calendarMeta';

export interface CalendarEventFormPayload {
  title: string;
  eventType: CalendarEventType;
  startDate: string;
  endDate: string;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  description: string | null;
  color: CalendarEventColor | null;
  sticker: string | null;
  isCompanyWide: boolean;
  departmentIds: string[];
  isPinned: boolean;
}

interface CalendarEventModalProps {
  open: boolean;
  onClose: () => void;
  editingEvent: CompanyCalendarEvent | null;
  defaultDate: string;
  defaultEventType?: CalendarEventType;
  departments: Department[];
  submitting: boolean;
  onSubmit: (payload: CalendarEventFormPayload) => Promise<void>;
}

export function CalendarEventModal({
  open,
  onClose,
  editingEvent,
  defaultDate,
  defaultEventType = 'COMPANY_EVENT',
  departments,
  submitting,
  onSubmit,
}: CalendarEventModalProps) {
  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState<CalendarEventType>(defaultEventType);
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [isAllDay, setIsAllDay] = useState(true);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('17:00');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<CalendarEventColor | null>(null);
  const [sticker, setSticker] = useState<string | null>(null);
  const [isCompanyWide, setIsCompanyWide] = useState(true);
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  const [isPinned, setIsPinned] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingEvent) {
      setTitle(editingEvent.title);
      setEventType(editingEvent.eventType);
      setStartDate(editingEvent.startDate);
      setEndDate(editingEvent.endDate);
      setIsAllDay(editingEvent.isAllDay);
      setStartTime(editingEvent.startTime || '08:00');
      setEndTime(editingEvent.endTime || '17:00');
      setLocation(editingEvent.location || '');
      setDescription(editingEvent.description || '');
      setColor(editingEvent.color);
      setSticker(editingEvent.sticker);
      setIsCompanyWide(editingEvent.isCompanyWide);
      setDepartmentIds(editingEvent.departments.map((d) => d.id));
      setIsPinned(editingEvent.isPinned);
    } else {
      setTitle('');
      setEventType(defaultEventType);
      setStartDate(defaultDate);
      setEndDate(defaultDate);
      setIsAllDay(true);
      setStartTime('08:00');
      setEndTime('17:00');
      setLocation('');
      setDescription('');
      setColor(null);
      setSticker(null);
      setIsCompanyWide(true);
      setDepartmentIds([]);
      setIsPinned(defaultEventType === 'HOLIDAY');
    }
  }, [open, editingEvent, defaultDate, defaultEventType]);

  const toggleDept = (deptId: string) => {
    setDepartmentIds((prev) =>
      prev.includes(deptId) ? prev.filter((id) => id !== deptId) : [...prev, deptId]
    );
  };

  const handleStartDateChange = (next: string) => {
    setStartDate(next);
    if (endDate < next) setEndDate(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (title.trim().length < 2) {
      setError('Vui lòng nhập tiêu đề (tối thiểu 2 ký tự).');
      return;
    }
    if (endDate < startDate) {
      setError('Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.');
      return;
    }
    if (!isCompanyWide && departmentIds.length === 0) {
      setError('Vui lòng chọn ít nhất 1 bộ phận áp dụng (hoặc chọn Toàn công ty).');
      return;
    }
    if (!isAllDay && startDate === endDate && endTime <= startTime) {
      setError('Giờ kết thúc phải lớn hơn giờ bắt đầu.');
      return;
    }

    await onSubmit({
      title: title.trim(),
      eventType,
      startDate,
      endDate,
      isAllDay,
      startTime: isAllDay ? null : startTime,
      endTime: isAllDay ? null : endTime,
      location: location.trim() || null,
      description: description.trim() || null,
      color,
      sticker,
      isCompanyWide,
      departmentIds: isCompanyWide ? [] : departmentIds,
      isPinned,
    });
  };

  const activeColor = color ?? EVENT_TYPE_MAP[eventType].defaultColor;
  const activeStyle = COLOR_STYLES[activeColor];
  const activeSticker = sticker || EVENT_TYPE_MAP[eventType].defaultSticker;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        editingEvent
          ? editingEvent.eventType === 'HOLIDAY'
            ? 'Chỉnh sửa Ngày lễ'
            : 'Chỉnh sửa Sự kiện'
          : eventType === 'HOLIDAY'
            ? 'Thêm cấu hình Ngày lễ'
            : 'Thêm Sự kiện vào Lịch công ty'
      }
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* Live Preview Bar */}
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            <Sparkles className="h-3 w-3 text-primary" />
            Xem trước thanh sự kiện trên cuốn lịch
          </div>
          <div
            className={cn(
              'flex h-8 items-center gap-2 rounded-lg border px-3 text-xs font-bold shadow-sm transition-all',
              activeStyle.bar
            )}
          >
            <span className="text-sm leading-none">{activeSticker}</span>
            {!isAllDay && startTime && (
              <span className="rounded bg-black/15 px-1.5 py-0.5 text-[10px] font-semibold">
                {startTime}
              </span>
            )}
            <span className="truncate">
              {title.trim() ||
                (eventType === 'HOLIDAY'
                  ? 'Nghỉ lễ toàn công ty...'
                  : 'Tên sự kiện nổi bật trên lịch...')}
            </span>
            <span className="ml-auto shrink-0 rounded bg-white/20 px-2 py-0.5 text-[10px]">
              {formatEventDateRange(startDate, endDate)}
            </span>
          </div>
        </div>

        {/* Event type visual selector */}
        <div>
          <Label>Loại lịch</Label>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {EVENT_TYPE_LIST.map((item) => {
              const selected = eventType === item.type;
              const style = COLOR_STYLES[item.defaultColor];
              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => {
                    setEventType(item.type);
                    setColor(null);
                    setSticker(null);
                    if (item.type === 'HOLIDAY') {
                      setIsAllDay(true);
                    }
                  }}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition-all',
                    selected
                      ? cn(style.badge, 'ring-2 ring-offset-1 ring-current shadow-sm')
                      : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                  )}
                >
                  <span className="text-base leading-none">{item.defaultSticker}</span>
                  <span className="truncate">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Title */}
        <div>
          <Label htmlFor="cal-title">
            {eventType === 'HOLIDAY' ? 'Tên ngày lễ *' : 'Tên sự kiện *'}
          </Label>
          <Input
            id="cal-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              eventType === 'HOLIDAY'
                ? 'VD: Nghỉ lễ 30/4 - 1/5, Tết Nguyên Đán...'
                : 'VD: Giải Golf Đầm Vạc mở rộng, Họp giao ban tháng...'
            }
            required
          />
        </div>

        {/* Date range + All-day toggle */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="cal-start">Từ ngày *</Label>
            <Input
              id="cal-start"
              type="date"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="cal-end">Đến ngày *</Label>
            <Input
              id="cal-end"
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={isAllDay}
              onChange={(e) => setIsAllDay(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-primary focus:ring-primary"
            />
            Cả ngày
          </label>

          {!isAllDay && (
            <div className="flex items-center gap-2">
              <TimeInput24h
                value={startTime}
                onChange={setStartTime}
                allowEmpty
                className="h-8 w-[108px] text-xs px-2"
                ariaLabel="Giờ bắt đầu"
              />
              <span className="text-xs text-zinc-400">→</span>
              <TimeInput24h
                value={endTime}
                onChange={setEndTime}
                allowEmpty
                className="h-8 w-[108px] text-xs px-2"
                ariaLabel="Giờ kết thúc"
              />
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-primary focus:ring-primary"
            />
            <Pin className="h-3.5 w-3.5 text-amber-500" />
            Ghim nổi bật
          </label>
        </div>

        {/* Vibrant 8-Color Picker + 20-Sticker Picker */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-zinc-200 p-3">
            <Label className="mb-2 block">Màu sắc dải lịch (8 tone)</Label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_KEYS.map((c) => {
                const isSelected = activeColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    title={COLOR_STYLES[c].label}
                    onClick={() => setColor(c)}
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-full shadow-sm transition-transform',
                      COLOR_STYLES[c].swatch,
                      isSelected
                        ? 'scale-110 ring-2 ring-zinc-900 ring-offset-2'
                        : 'opacity-80 hover:scale-105 hover:opacity-100'
                    )}
                  >
                    {isSelected && <Check className="h-4 w-4 text-white drop-shadow" />}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 text-[11px] font-medium text-zinc-500">
              Đang chọn: <span className="text-zinc-800">{activeStyle.label}</span>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 p-3">
            <div className="mb-2 flex items-center justify-between">
              <Label className="mb-0">Sticker / Biểu tượng</Label>
              {sticker && (
                <button
                  type="button"
                  onClick={() => setSticker(null)}
                  className="text-[11px] font-medium text-zinc-500 hover:text-zinc-800 hover:underline"
                >
                  Dùng mặc định
                </button>
              )}
            </div>
            <div className="grid grid-cols-10 gap-1">
              {CALENDAR_STICKERS.map((emoji) => {
                const selected = activeSticker === emoji;
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setSticker(emoji)}
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-lg text-base transition-all hover:scale-110',
                      selected
                        ? 'bg-primary/15 ring-2 ring-primary'
                        : 'hover:bg-zinc-100'
                    )}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scope: Company-wide vs Specific departments */}
        <div className="space-y-2.5 rounded-xl border border-zinc-200 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label className="mb-0">Phạm vi áp dụng</Label>
            <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setIsCompanyWide(true)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-all',
                  isCompanyWide
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                <Globe2 className="h-3.5 w-3.5" />
                Toàn công ty
              </button>
              <button
                type="button"
                onClick={() => setIsCompanyWide(false)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-all',
                  !isCompanyWide
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                <Building2 className="h-3.5 w-3.5" />
                Chọn bộ phận ({departmentIds.length})
              </button>
            </div>
          </div>

          {!isCompanyWide && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                <span>
                  Chọn các bộ phận áp dụng {eventType === 'HOLIDAY' ? 'ngày lễ' : 'sự kiện'} này:
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDepartmentIds(departments.map((d) => d.id))}
                    className="font-medium text-primary hover:underline"
                  >
                    Chọn tất cả
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setDepartmentIds([])}
                    className="font-medium text-zinc-500 hover:underline"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {departments.map((dept) => {
                  const selected = departmentIds.includes(dept.id);
                  return (
                    <button
                      key={dept.id}
                      type="button"
                      onClick={() => toggleDept(dept.id)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-all',
                        selected
                          ? 'border-primary bg-primary/10 text-primary shadow-sm'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                      )}
                    >
                      {selected && <Check className="h-3 w-3" />}
                      {dept.code}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Location */}
        <div>
          <Label htmlFor="cal-location">Địa điểm (tùy chọn)</Label>
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400" />
            <Input
              id="cal-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="VD: Clubhouse, Hội trường tầng 2..."
              className="pl-8"
            />
          </div>
        </div>

        {/* Description */}
        <div>
          <Label htmlFor="cal-desc">Ghi chú / Nội dung chi tiết</Label>
          <textarea
            id="cal-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Nhập thông tin chi tiết để các phòng ban nắm rõ..."
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Hủy
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting
              ? 'Đang lưu...'
              : editingEvent
                ? 'Lưu thay đổi'
                : eventType === 'HOLIDAY'
                  ? 'Lưu ngày lễ'
                  : 'Thêm vào lịch'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
