import { createNextState } from '@reduxjs/toolkit'
import type { Episode, Season, Show } from './sourceTypes'

type ShowTarget = { showId: string }
type SeasonTarget = ShowTarget & { seasonId: string }
type EpisodeTarget = SeasonTarget & { episodeId: string }

export const addShow = (shows: Show[], show: Show) => [...shows, show]

export const addSeason = createNextState(
  (shows: Show[], { showId, season }: ShowTarget & { season: Season }) => {
    shows.find((show) => show.id === showId)?.seasons.push(season)
  },
)

export const addEpisodes = createNextState(
  (shows: Show[], { showId, seasonId, episodes }: SeasonTarget & { episodes: Episode[] }) => {
    const show = shows.find((show) => show.id === showId)
    const season = show?.seasons.find((season) => season.id === seasonId)
    if (season && episodes.length) season.episodes.push(...episodes)
  },
)

export const removeShow = createNextState((shows: Show[], { showId }: ShowTarget) => {
  const index = shows.findIndex((show) => show.id === showId)
  if (index !== -1) shows.splice(index, 1)
})

export const removeSeason = createNextState((shows: Show[], { showId, seasonId }: SeasonTarget) => {
  const show = shows.find((show) => show.id === showId)
  if (!show) return
  const index = show.seasons.findIndex((season) => season.id === seasonId)
  if (index !== -1) show.seasons.splice(index, 1)
})

export const removeEpisode = createNextState(
  (shows: Show[], { showId, seasonId, episodeId }: EpisodeTarget) => {
    const show = shows.find((show) => show.id === showId)
    const season = show?.seasons.find((season) => season.id === seasonId)
    if (!season) return
    const index = season.episodes.findIndex((episode) => episode.id === episodeId)
    if (index !== -1) season.episodes.splice(index, 1)
  },
)
