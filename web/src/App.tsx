
import { useEffect, useState, type FormEvent } from 'react'
import './App.css'
import { initTelegram, getTelegramUser } from './telegram'
import { habitApi, type Habit, type HistoryDay } from './api'

const WEEKDAYS = [
  { value: '1', label: 'Пн' },
  { value: '2', label: 'Вт' },
  { value: '3', label: 'Ср' },
  { value: '4', label: 'Чт' },
  { value: '5', label: 'Пт' },
  { value: '6', label: 'Сб' },
  { value: '7', label: 'Вс' },
]

const ALL_DAYS = WEEKDAYS.map(day => day.value)

function getTodayKey(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatDays(days: string[]) {
  return WEEKDAYS
    .filter(day => days.includes(day.value))
    .map(day => day.label)
    .join(', ')
}

function App() {
  const [userName, setUserName] = useState('Друг')
  const [habits, setHabits] = useState<Habit[]>([])
  const [history, setHistory] = useState<HistoryDay[]>([])
  const [tab, setTab] = useState<'overview' | 'habits' | 'stats'>('overview')

  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('✨')
  const [time, setTime] = useState('12:00')
  const [selectedDays, setSelectedDays] = useState<string[]>(ALL_DAYS)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const todayKey = getTodayKey()

  const completed = habits.filter(h => Boolean(h.done)).length
  const progress = habits.length
    ? Math.round((completed / habits.length) * 100)
    : 0

  async function loadHistory() {
    const result = await habitApi.getHistory(30)
    setHistory(result.history)
  }

  useEffect(() => {
    initTelegram()

    const user = getTelegramUser()

    if (user?.first_name) {
      setUserName(user.first_name)
    }

    async function loadData() {
      try {
        setLoading(true)
        setError('')

        const [habitsData, historyData] = await Promise.all([
          habitApi.getHabits(),
          habitApi.getHistory(30),
        ])

        setHabits(habitsData.map(h => ({
          ...h,
          days: h.days || ALL_DAYS,
          done: Boolean(h.done),
        })))

        setHistory(historyData.history)
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Не удалось загрузить данные'
        )
      } finally {
        setLoading(false)
      }
    }

    void loadData()
  }, [])

  const date = new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date())

  const historyMap = new Map(
    history.map(day => [day.date, day.progress])
  )

  const week = Array.from({ length: 7 }, (_, index) => {
    const day = new Date()
    day.setDate(day.getDate() - 6 + index)

    const key = getTodayKey(day)

    return {
      key,
      value: key === todayKey
        ? progress
        : historyMap.get(key) ?? 0,
      weekday: new Intl.DateTimeFormat('ru-RU', {
        weekday: 'short',
      }).format(day).replace('.', ''),
      day: day.getDate(),
    }
  })

  const streak = (() => {
    let count = 0
    const day = new Date()

    if (progress !== 100) {
      day.setDate(day.getDate() - 1)
    }

    for (let i = 0; i < 30; i++) {
      const key = getTodayKey(day)

      if (historyMap.get(key) !== 100) break

      count++
      day.setDate(day.getDate() - 1)
    }

    return count
  })()

  function toggleDay(day: string) {
    setSelectedDays(current =>
      current.includes(day)
        ? current.filter(item => item !== day)
        : [...current, day].sort()
    )
  }

  function resetForm() {
    setName('')
    setEmoji('✨')
    setTime('12:00')
    setSelectedDays(ALL_DAYS)
  }

  async function refreshHistory() {
    try {
      await loadHistory()
    } catch (err) {
      console.error('History loading error:', err)
    }
  }

  async function toggleHabit(id: number) {
    try {
      setError('')

      const result = await habitApi.toggleHabit(id)

      setHabits(current =>
        current.map(h =>
          h.id === id ? { ...h, done: result.done } : h
        )
      )

      await refreshHistory()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось обновить привычку'
      )
    }
  }

  async function addHabit(e: FormEvent) {
    e.preventDefault()

    if (!name.trim()) return

    if (selectedDays.length === 0) {
      setError('Выбери хотя бы один день недели')
      return
    }

    try {
      setError('')

      const newHabit = await habitApi.addHabit({
        name: name.trim(),
        emoji,
        time,
        days: selectedDays,
      })

      setHabits(current => [
        ...current,
        {
          ...newHabit,
          days: newHabit.days || selectedDays,
          done: Boolean(newHabit.done),
        },
      ])

      resetForm()
      setShowForm(false)

      await refreshHistory()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось добавить привычку'
      )
    }
  }

  async function deleteHabit(id: number) {
    try {
      setError('')

      await habitApi.deleteHabit(id)

      setHabits(current => current.filter(h => h.id !== id))

      await refreshHistory()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось удалить привычку'
      )
    }
  }

  return (
    <main className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">H</div>
          <span>habitflow<span className="brand-dot">.</span></span>
        </div>
        <div className="avatar">
          {userName.slice(0, 1).toUpperCase()}
        </div>
      </header>

      <section className="welcome">
        <p className="date">{date}</p>
        <h1>Привет, {userName}!<br /><span>Твой прогресс.</span></h1>
        <p className="subtitle">
          Маленькие шаги создают большие результаты.
        </p>
      </section>

      {error && (
        <div className="error-message">
          {error}
        </div>
      )}

      <section className="progress-card">
        <div className="progress-heading">
          <div>
            <p className="muted">ТВОЙ РЕЗУЛЬТАТ СЕГОДНЯ</p>
            <div className="progress-number">
              {progress}<span>%</span>
            </div>
          </div>

          <div className="progress-circle">
            <svg viewBox="0 0 100 100">
              <circle className="circle-bg" cx="50" cy="50" r="42" />
              <circle
                className="circle-value"
                cx="50"
                cy="50"
                r="42"
                style={{ strokeDasharray: `${progress * 2.64} 264` }}
              />
            </svg>
            <span>✦</span>
          </div>
        </div>

        <div className="progress-line">
          <div style={{ width: `${progress}%` }} />
        </div>

        <div className="progress-bottom">
          <span>Выполнено: {completed}</span>
          <span>Всего: {habits.length}</span>
        </div>
      </section>

      <div className="stats">
        <div className="stat-card">
          <span>✅</span>
          <strong>{completed}</strong>
          <small>Выполнено</small>
        </div>

        <div className="stat-card">
          <span>⏳</span>
          <strong>{habits.length - completed}</strong>
          <small>Осталось</small>
        </div>

        <div className="stat-card">
          <span>🔥</span>
          <strong>{streak}</strong>
          <small>Дней подряд</small>
        </div>
      </div>

      <nav className="tabs">
        <button
          className={tab === 'overview' ? 'tab active' : 'tab'}
          onClick={() => setTab('overview')}
        >
          Обзор
        </button>

        <button
          className={tab === 'habits' ? 'tab active' : 'tab'}
          onClick={() => setTab('habits')}
        >
          Привычки
        </button>

        <button
          className={tab === 'stats' ? 'tab active' : 'tab'}
          onClick={() => setTab('stats')}
        >
          Статистика
        </button>
      </nav>

      {loading ? (
        <section className="habits-section">
          <p className="empty">Загружаем твои привычки...</p>
        </section>
      ) : tab !== 'stats' ? (
        <section className="habits-section">
          <div className="section-heading">
            <div>
              <h2>
                {tab === 'overview' ? 'Твои задачи' : 'Все привычки'}
              </h2>
              <p>
                {tab === 'overview'
                  ? 'Сделай сегодняшний день лучше'
                  : 'Управляй своим расписанием'}
              </p>
            </div>

            <button
              className="add-button"
              onClick={() => {
                setError('')
                setShowForm(!showForm)
              }}
            >
              +
            </button>
          </div>

          {showForm && (
            <form className="habit-form" onSubmit={addHabit}>
              <h3>Новая привычка</h3>

              <label>Название</label>
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Например, прогулка"
                required
              />

              <label>Эмодзи</label>
              <input
                value={emoji}
                onChange={e => setEmoji(e.target.value)}
                maxLength={4}
              />

              <label>Время</label>
              <input
                type="time"
                value={time}
                onChange={e => setTime(e.target.value)}
              />

              <label>Дни недели</label>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                  margin: '10px 0 18px',
                }}
              >
                {WEEKDAYS.map(day => (
                  <label
                    key={day.value}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '9px 11px',
                      borderRadius: '10px',
                      border: '1px solid #ccc',
                      background: selectedDays.includes(day.value)
                        ? '#dcefe5'
                        : 'transparent',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedDays.includes(day.value)}
                      onChange={() => toggleDay(day.value)}
                    />
                    {day.label}
                  </label>
                ))}
              </div>

              <p style={{ fontSize: '13px', opacity: 0.7 }}>
                Выбрано дней: {selectedDays.length} из 7
              </p>

              <button className="submit-button" type="submit">
                Добавить привычку
              </button>

              <button
                className="cancel-button"
                type="button"
                onClick={() => {
                  setShowForm(false)
                  resetForm()
                }}
              >
                Отмена
              </button>
            </form>
          )}

          <div className="habit-list">
            {habits.map(habit => (
              <article
                className={`habit-card ${habit.done ? 'completed' : ''}`}
                key={habit.id}
              >
                <div className="habit-emoji">{habit.emoji}</div>

                <div className="habit-info">
                  <h3>{habit.name}</h3>
                  <p>◷ {habit.time}</p>
                  <p style={{ fontSize: '12px', opacity: 0.65 }}>
                    {formatDays(habit.days || ALL_DAYS)}
                  </p>
                </div>

                <button
                  className={`check-button ${habit.done ? 'checked' : ''}`}
                  onClick={() => void toggleHabit(habit.id)}
                >
                  {habit.done ? '✓' : ''}
                </button>

                {tab === 'habits' && (
                  <button
                    className="delete-button"
                    onClick={() => void deleteHabit(habit.id)}
                  >
                    ×
                  </button>
                )}
              </article>
            ))}

            {habits.length === 0 && (
              <p className="empty">
                Пока привычек нет. Добавь первую!
              </p>
            )}
          </div>
        </section>
      ) : (
        <section className="statistics-section">
          <div className="section-heading">
            <div>
              <h2>Твоя неделя 📊</h2>
              <p>Результаты за последние 7 дней</p>
            </div>
          </div>

          <div className="weekly-card">
            <h2>Прогресс по дням</h2>

            <div className="weekly-chart">
              {week.map(day => (
                <div className="chart-column" key={day.key}>
                  <strong>{day.value}%</strong>

                  <div className="chart-bar">
                    <div
                      className="chart-fill"
                      style={{ height: `${day.value}%` }}
                    />
                  </div>

                  <span>{day.weekday}</span>
                  <small>{day.day}</small>
                </div>
              ))}
            </div>
          </div>

          <div className="result-card">
            <span className="result-emoji">🏆</span>
            <strong>{progress}%</strong>
            <p>Сегодняшний результат</p>
          </div>

          <div className="result-card">
            <span className="result-emoji">🔥</span>
            <strong>{streak}</strong>
            <p>Дней подряд с выполнением всех привычек</p>
          </div>

          <div className="result-card">
            <span className="result-emoji">✅</span>
            <strong>{completed}</strong>
            <p>Выполнено привычек сегодня</p>
          </div>
        </section>
      )}

      <footer className="footer">
        <span>HABITFLOW</span>
        <p>Становись лучше каждый день ✦</p>
      </footer>
    </main>
  )
}

export default App
