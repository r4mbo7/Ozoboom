import { locale } from '../shared/i18n';
import { EIGHTH_SECONDS } from '../audio/ambience';
import { beatSeconds } from '../audio/clock';
import { weaponTake } from '../audio/sfx';
import { APP_VERSION, buildFeedbackReport, feedbackMeta, relay, openFeedback } from '../feedback';
import type { OnlineMeta } from '../feedback/report';
import { TRACKS } from '../data/tracks';
import { playedSets } from '../data/played-sets';
import type { GameContent, SetDefinition } from '../data/types';
import { createInputHub } from '../input/hub';
import { navigatorGamepads } from '../input/gamepad';
import type { DeviceId, InputSnapshot } from '../input/intents';
import { createKeyNames, learnKeyboardLayout } from '../input/key-names';
import { createPlayerKeys } from '../input/profile';
import { createPortraits, createRenderer, paintMask } from '../render';
import { createFramePace } from '../render/frame-pace';
import { NO_ARENA_GUIDE, arenaGuide } from './arena-guide';
import type { GameEvent, GameMode } from '../shared/stats';
import type { MenuHeard } from '../shared/menu-score';
import { TICK_MS, type Tempo } from '../shared/tempo';
import { scoreOf } from '../sim/score';
import { setOf, setTempo } from '../sim/lineup';
import type { ReplayBeats } from '../sim/commands';
import { createLocalSource } from '../net/local';
import type { CommandSource } from '../net/types';
import type { CameraFocus } from '../render/types';
import type { PlayerSlot } from '../sim/initial-state';
import { chill } from '../sim/chill';
import type { PlayerId, SimState } from '../sim/state';
import {
  type ClassPickerModel,
  type EndSession,
  type StagePickerModel,
  type LocalPlayer,
  type StageCard,
  type SoundLevel,
  type UiFrame,
  VOLUME_STEPS,
  createUi,
  openRemap,
  hasTouchScreen,
  prefersCalmMode,
  showRendererUnavailable,
} from '../ui';
import { type DevOptions, benchSlots, createDevProbe, devScene, momentSteps } from './dev';
import { createBackgroundPlay } from './background-play';
import { createDefeatFade } from './defeat-fade';
import { createDialogs } from './dialogs';
import { createFpsMeter } from './fps';
import { frameTarget, hidesStage } from './frame-target';
import { createGameSound } from './game-audio';
import { createStageScores } from './stage-score';
import { createFixedStepLoop } from './loop';
import { watchPageLeave } from './page-leave';
import { choiceCallbacks } from './choices';
import type { Assist } from './controls';
import { type Interruption, type Online, type OnlineMatch, createOnline } from './online';
import { guestLeftText } from './online-text';
import { createLinkCut } from './link-cut';
import {
  IDLE_SNAPSHOT,
  createMatch,
  withoutPresses,
  withoutPressesView,
  type InputView,
  type Match,
} from './match';
import { endingMs, endingTicks } from './ending';
import { openAudioOnGesture } from './gesture';
import { playsInFrame } from './forced-landscape';
import { enterLandscapeFullscreen, fullscreenOnFirstTouch } from './fullscreen';
import { createPauseScreen } from './pause';
import { platformOf } from './platform';
import { createLandscapeSetting } from './landscape-setting';
import { loadPlayerPrefs } from './prefs';
import { createSeats, openerOf, type LaunchedSeats } from './seats';
import { type Settings, createSettings } from './settings';
import { createMoodFollow, listen, soundOf, type Screen } from './sound';
import { createStageListen } from './stage-listen';
import { createCrashReport } from './crash';
import { createGameStats, outcomeOf, sendGameEvent } from './stats';
import { keepRecord } from './records';
import { forgetRoom, startFrom } from './room-memory';
import { nightOf, ranksRun } from './board';
import { FULL_BOARD } from './full';
import { browserStorage } from './storage';
import { changelogNews, seeChangelog } from './changelog-seen';
import { FULL_RELEASES } from '../data/full';
import { createTeamPause, pauseItems, pausingPlayer } from './team-pause';
import { createToast } from './toast';
import { drawTrack, posterOf, stageTracks, trackOf } from './track';
import { countVisit } from './visits';
import { CHILL_SLOTS, kindStart } from './game-kind';
import { stageCards } from '../ui/lobby-model';
import type { EntryPoster, GameKind, UiCallbacks, UpgradeCue } from '../ui/types';
import { showsStageChoice } from '../ui/teaser';
import { createPrompts } from '../ui/prompts';
import { namedInTeam, statsSheetOf } from '../ui/stats-model';
import { createStatsSheet } from '../ui/stats-sheet';
import { chooseLocale } from './locale';
import { startOrExplain } from './renderer-start';
import { createStillness } from './stillness';
import { createWeaponScenes } from './weapon-scenes';
import { downloadJson } from './download';
import { type RecordedGame, type Recorder, type Recording, createRecorder } from './recording';
import { onlinePickBeats } from './pick-lead';
import {
  type BeatStep,
  createBeatSteps,
  createResumeBeat,
  hostWentOn,
  playDue,
} from './resume-beat';
import { createEntryClock, stageEntry } from './stage-entry';
import { TUTORIAL } from '../data/tutorial';

const SOLO_FOCUS: CameraFocus = { kind: 'player', playerId: 0 };
const TOGETHER_FOCUS: CameraFocus = { kind: 'everyone' };
// Past 4 ticks a frame (under 7.25 fps) the game slows down, so a hitch never lands a burst of hits.
const MAX_TICKS_PER_FRAME = 4;

// A recorded game played back instead of the title, its steps served by `source`.
export interface Replay {
  readonly recording: Recording;
  readonly source: CommandSource;
  // A film renders the game's sound offline, in step with the page clock, into the context this
  // returns; `loaded` settles once the files the replay plays next have decoded.
  readonly audio?: (loaded: () => Promise<void>) => BaseAudioContext;
  // A film's own camera; absent, the one of a watched game.
  readonly camera?: { readonly focus?: CameraFocus; readonly viewHeight?: number };
  // While a film runs to its next shot, the steps each tick plays at once, unheard and undrawn; 0
  // the rest of the time.
  readonly rush?: () => number;
}

type MatchStart = Omit<RecordedGame, 'version' | 'query'>;

export async function startGame(
  root: HTMLElement,
  dev: DevOptions,
  replay?: Replay,
): Promise<void> {
  let screen: Screen = 'title';
  let gameMode: GameMode = 'solo';
  const sendEvent = (event: GameEvent): void => {
    sendGameEvent(event, import.meta.env.VITE_STATS_URL, window.location.search, (url, data) =>
      navigator.sendBeacon(url, data),
    );
  };
  // Listening before the stage is built counts a renderer that fails to start, too.
  const reportCrash = createCrashReport({
    version: __APP_RELEASE__,
    origin: window.location.origin,
    scene: () =>
      screen === 'game' || screen === 'ending'
        ? { stage: match.session.state.setId, mode: gameMode }
        : null,
    send: sendEvent,
  });
  window.addEventListener('error', (event) => {
    reportCrash(event.error, 'event');
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportCrash(event.reason, 'promise');
  });
  const { content } = dev;
  const first = content.sets[0];
  if (first === undefined) {
    throw new Error('No set to play');
  }
  const defaultSet: SetDefinition = first;
  const stages: readonly StageCard[] = stageCards(content.sets);
  const classIds = content.classes.map((definition) => definition.id);
  const prefs = loadPlayerPrefs(browserStorage, content, prefersCalmMode());
  const keys = createPlayerKeys(prefs.keys);
  const names = createKeyNames();
  void learnKeyboardLayout(names);
  const prompts = createPrompts(keys, names);

  const platform = platformOf(window);
  const stage = document.createElement('div');
  stage.className = 'game-stage';
  root.append(stage);
  const renderer = await startOrExplain(
    createRenderer(stage, { calmMode: prefs.calmMode }, content, dev.light),
    () => {
      stage.remove();
      showRendererUnavailable(
        root,
        () => {
          window.location.reload();
        },
        platform.quit,
      );
    },
  );
  const stillness = createStillness();
  const stageScores = createStageScores(renderer, (setId) =>
    playedSets(content).find((candidate) => candidate.id === setId),
  );
  let stageSize = { width: stage.clientWidth, height: stage.clientHeight };
  const hub = createInputHub(stage, keys, names);
  const { audio, landings } = createGameSound(
    content,
    {
      state: () => match.session.state,
      lastTrackId: () => prefs.trackId,
      setNamed,
      online: () => onlineMatch !== null,
      ...(replay?.audio === undefined ? {} : { film: replay.audio }),
    },
    dev,
    () => match,
  );

  const entryClock = createEntryClock(audio, renderer);
  const followMood = createMoodFollow(audio);
  // The names the poster of the entry shows.
  let poster: EntryPoster | null = null;
  const stageListen = createStageListen(content, audio, applySound);

  let stageId = prefs.stageId;
  // What the match plays; a chill's end and leaving come back to its stage on the Programme.
  let kind: GameKind = 'run';
  let frozenAlpha = 0;
  const resumeBeat = createResumeBeat(audio, renderer, {
    role: () => onlineMatch?.role ?? null,
    source: () => match.source,
    beatSeconds: () => beatSeconds(stageTempo()),
  });
  // What the arena shows of the guide of the last step.
  let arena = NO_ARENA_GUIDE;
  let endingLeft = 0;
  // A replayed game is no run of this player's.
  const board =
    (replay === undefined ? FULL_BOARD.entry : undefined)?.({
      fetch: (input, init) => fetch(input, init),
      storage: browserStorage,
      pseudo: () => prefs.pseudo,
      keepPseudo: (pseudo) => {
        settings.remember('pseudo', pseudo);
      },
      online: () => navigator.onLine,
      show: (line) => {
        ui.setBoardLine(line);
      },
      showTop: (top) => {
        ui.setBoardTop(top);
      },
    }) ?? null;
  let recorder: Recorder | null = null;
  let rankedNight: string | null = null;
  let onlineMatch: OnlineMatch | null = null;
  let match = soloMatch();
  let onlineLobby = false;
  let interruption: Interruption | null = null;
  const stepPace = { now: () => performance.now(), tickMs: TICK_MS / dev.speed };
  const maxTicksPerFrame = MAX_TICKS_PER_FRAME * dev.speed;
  // The steps an online game may still play this frame: a late peer catches up to the clock.
  let onlineSteps = 0;
  const linkCut = createLinkCut();
  const beatSteps = createBeatSteps({
    beat: resumeBeat,
    state: currentState,
    step: stepOnce,
    goesOn: followsHost,
    resumed: beatResumed,
    source: () => match.source,
  });
  const seats = createSeats(classIds, () => prefs.classId);
  let lobbySeats: LaunchedSeats | null = null;
  let view: InputView = { devices: new Map(), merged: IDLE_SNAPSHOT };
  let uiSnapshot: InputSnapshot | null = null;
  let uiPlayers: readonly LocalPlayer[] = [];
  let played = false;
  let momentStep: ((state: SimState) => void) | null = null;
  const fps = createFpsMeter();
  const pace = createFramePace();
  const probe =
    dev.mode === null
      ? null
      : createDevProbe(
          () => match.session.state,
          () => match.seats,
          () =>
            onlineMatch === null
              ? null
              : {
                  role: onlineMatch.role,
                  pending: match.source.pending,
                  roundTripMs: online.roundTripMs,
                  connectMs: online.connectMs,
                  cut: linkCut.shown,
                  cutLink: (ms) => {
                    online.cutLink(ms);
                  },
                  musicResyncs: audio.resyncTicks(),
                },
        );
  const toast = createToast(root);
  const stats = createGameStats(sendEvent);
  renderer.setOptions({ focus: match.focus });
  const weaponScenes = createWeaponScenes(content, renderer);
  const settings = createSettings(browserStorage, prefs, applySound, (calmMode) => {
    renderer.setOptions({ calmMode });
    ui.setCalmMode(calmMode);
  });
  const dialogs = createDialogs(navigatorGamepads);
  const portraits = createPortraits(
    content.classes,
    () => prefs.calmMode,
    () => screen === 'game',
  );
  const latestRelease = FULL_RELEASES[0]?.version;
  let boardReads = 0;
  const readBoard = FULL_BOARD.read;

  const ui = createUi(
    root,
    {
      ...gameCallbacks(),
      ...settingsCallbacks(settings, { openForm, openControls }),
      onChangelogOpened() {
        seeChangelog(browserStorage, latestRelease);
      },
      // A build without a board has no Classement on its title.
      ...(readBoard === undefined
        ? {}
        : {
            onLeaderboardOpened() {
              // Only the answer to the last opening shows: an earlier, slower one is an older board.
              boardReads += 1;
              const read = boardReads;
              const env = {
                fetch: (input: RequestInfo | URL) => fetch(input),
                storage: browserStorage,
              };
              void readBoard(env, nightOf(new Date())).then((board) => {
                if (read === boardReads) {
                  ui.setLeaderboard(board);
                }
              });
            },
          }),
      ...(platform.quit === undefined ? {} : { onQuitApp: platform.quit }),
      // The desktop app's bridge is on its page, not on a frame of it, and the choice has to outlive a reload.
      ...(platform.quit === undefined && hasTouchScreen() && browserStorage() !== null
        ? {
            onToggleForceLandscape: createLandscapeSetting({
              settings,
              storage: browserStorage,
              tab: tabStorage,
              page: window,
              stageChosen: () => (screen === 'stage' ? stageId : null),
            }),
          }
        : {}),
      ...menuCallbacks(),
      ...choiceCallbacks({
        seats,
        audio,
        settings,
        setIds: content.sets.map((definition) => definition.id),
        room: () => online,
        inRoom: () => onlineLobby,
        screen: () => screen,
        pickStage(setId) {
          stageId = setId;
        },
        showStagePicker() {
          ui.showStagePicker(stagePicker());
        },
        showClassPicker() {
          ui.showClassPicker(classPicker());
        },
        launch,
        playAlone: play,
      }),
    },
    prompts,
    content.classes,
    portraits.create,
  );
  ui.showChangelogNews(changelogNews(browserStorage, latestRelease));
  void countVisit(window.location.hostname, (url) => fetch(url)).then((count) => {
    if (count !== null) ui.showVisits(count);
  });
  const online = createOnline({
    ui,
    stages,
    stageId: () => stageId,
    endless: () => prefs.endless,
    festival: () => prefs.festival,
    classIds,
    classId: () => prefs.classId,
    pseudo: () => prefs.pseudo,
    trackId: nextTrackId,
    version: () => probe?.forcedVersion ?? APP_VERSION,
    pace: stepPace,
    onMatch: startOnline,
    onLobby: showOnlineLobby,
    onInterruption: interrupt,
    onGuestLeft(playerId) {
      toast.show(guestLeftText(match.session.state.players, playerId));
    },
    tab: tabStorage,
  });
  const fade = createDefeatFade(root);
  const pauseSheet = createStatsSheet('pause');
  const pause = createTeamPause(
    createPauseScreen(
      root,
      prompts,
      pauseItems(settings, {
        resume: () => {
          pause.resume();
        },
        openControls,
        openForm,
        quit,
        backToLobby,
        online: () => onlineMatch !== null,
        leadsTeam: () => teamSession()?.role === 'host',
      }),
      sheetOfPauser,
    ),
    { online: () => onlineMatch !== null, changed: applySound },
  );
  if (replay === undefined) {
    showTitle();
  } else {
    watch(replay);
  }
  applySound();

  // The build of the player who paused, beside the pause menu.
  function sheetOfPauser(): HTMLElement | null {
    const playerId = pausingPlayer(match.seats, pause.pauser);
    const { state } = match.session;
    const player = state.players.find((candidate) => candidate.id === playerId);
    const sheet =
      player === undefined
        ? null
        : statsSheetOf(
            namedInTeam(player, state.players.length > 1),
            content,
            setTempo(setOf(content, state.setId)).ticksPerBeat,
          );
    if (sheet === null) {
      return null;
    }
    pauseSheet.update(sheet);
    return pauseSheet.element;
  }

  // The stage and class a card's scene shows for that player, null once they left.
  function stageOf(playerId: PlayerId): { setId: string; classId: string } | null {
    const { frame } = match.session;
    const player = frame.players.find((candidate) => candidate.id === playerId);
    return player === undefined ? null : { setId: frame.setId, classId: player.classId };
  }

  function gameCallbacks() {
    return {
      onRestart() {
        if (onlineMatch !== null) {
          online.relaunch();
        } else if (lobbySeats === null) {
          play();
        } else {
          launch(lobbySeats);
        }
      },
      onBackToLobby: backToLobby,
      onQuit: quit,
      onChooseUpgrade(playerId: PlayerId, upgradeId: string) {
        match.chooseUpgrade(playerId, upgradeId);
      },
      onRerollOffer(playerId: PlayerId) {
        match.rerollOffer(playerId);
      },
      onUpgradeCue(cue: UpgradeCue, variant: number) {
        audio.cue(cue, variant);
      },
      onShowWeapon(canvas: HTMLCanvasElement, weaponId: string, playerId: PlayerId) {
        const seen = stageOf(playerId);
        return seen === null ? null : weaponScenes.show(canvas, weaponId, seen.setId, seen.classId);
      },
      onShowTrap(canvas: HTMLCanvasElement, trapIds: readonly string[], playerId: PlayerId) {
        const seen = stageOf(playerId);
        return seen === null
          ? null
          : weaponScenes.showTrap(canvas, trapIds, seen.setId, seen.classId);
      },
      onLeaveNotice: quit,
    };
  }

  function menuCallbacks() {
    return {
      onStart: openStart,
      onBoardName(pseudo: string) {
        board?.name(pseudo);
      },
      onChooseClass(classId: string) {
        if (classIds.includes(classId)) {
          settings.remember('classId', classId);
          setMatch(soloMatch());
          if (screen === 'class') {
            ui.showClassPicker(classPicker());
          }
        }
      },
      onLeaveClassPicker() {
        if (showsStageChoice(stages.length)) {
          openStagePicker();
        } else {
          toTitle();
        }
      },
      onConfirmStage: openClassPicker,
      onLearn: learn,
      onLeaveStagePicker: toTitle,
      onPlayOnline: openOnline,
      onLeaveLobby: toTitle,
      onPaintMask: paintMask,
      onListenStage(setId: string | null) {
        if (setId === null) {
          stageListen.stop();
        } else {
          stageListen.play(setId);
        }
      },
      onChillStage: chillOn,
      onPaintClass: portraits.paint,
      onPlaySpecial(classId: string) {
        listen(audio, () => {
          audio.playSpecial(classId);
        });
      },
      onWeaponSound(weaponId: string) {
        const weapon = content.weapons?.find((candidate) => candidate.id === weaponId);
        const take =
          weapon === undefined ? [] : weaponTake(weapon.id, weapon.effect.kind, beatSeconds());
        return take.length === 0
          ? null
          : () => {
              listen(audio, () => {
                audio.hear(take);
              });
            };
      },
    };
  }

  function showTitle(): void {
    ui.showTitle({
      calmMode: prefs.calmMode,
      muted: prefs.muted,
      volume: prefs.volume,
      mix: prefs.mix,
      hitSound: prefs.hitSound,
      autoFire: prefs.autoFire,
      autoAim: prefs.autoAim,
      fullFrameRate: prefs.fullFrameRate,
      showFps: prefs.showFps,
      forceLandscape: prefs.forceLandscape,
      pseudo: prefs.pseudo,
      device: view.merged.device,
    });
  }

  function applySound(): void {
    if (screen !== 'game' || pause.stopsTheSet) {
      entryClock.cancel();
    }
    const sound = soundOf({
      screen,
      paused: pause.stopsTheSet || linkCut.shown,
      muted: prefs.muted,
      hidden: document.hidden,
      landing: landings.waiting(),
      listening: stageListen.listening(),
    });
    audio.setMuted(sound.muted);
    audio.setVolume(prefs.volume / VOLUME_STEPS);
    audio.setLevels({ music: heardLevel(prefs.mix.music), effects: heardLevel(prefs.mix.effects) });
    audio.setHitSound(prefs.hitSound);
    followMood(screen, sound.mood);
  }

  function newMatch(
    slots: readonly PlayerSlot[],
    locals: ReadonlyMap<PlayerId, DeviceId | null>,
    focus: CameraFocus,
    played: GameKind = 'run',
    setId = stageId,
  ): Match {
    kind = played;
    const { records, ...modes } = kindStart(played, setId, prefs);
    const start: MatchStart = {
      seed: dev.seed ?? crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
      ...modes,
      players: slots,
    };
    return createMatch({
      ...start,
      content,
      slots,
      locals,
      source: recorded(createLocalSource(), start, records),
      focus,
      assist: () => prefs,
      replayBeats: () => audio.replayBeats(),
    });
  }

  function recorded(source: CommandSource, start: MatchStart, records = true): CommandSource {
    const game = { version: APP_VERSION, query: window.location.search, ...start };
    rankedNight =
      records && board !== null && ranksRun(game, onlineMatch !== null)
        ? nightOf(new Date())
        : null;
    if (!dev.record && rankedNight === null) {
      recorder = null;
      return source;
    }
    recorder = createRecorder(source, game);
    return recorder.source;
  }

  // Once a game, at its end screen or when it is left: a match never played has nothing to keep.
  // `ranked`: the leaderboard takes the recording of this end.
  function saveRecording(state: SimState, ranked = false): string | null {
    const kept = recorder;
    recorder = null;
    if (kept === null || (screen !== 'game' && screen !== 'ending') || (!dev.record && !ranked)) {
      return null;
    }
    const text = kept.save(state, prefs.trackId);
    if (dev.record) {
      downloadJson(`ozoboom-${state.setId}-${String(state.seed)}.json`, text);
    }
    return text;
  }

  function watch({ recording, source, camera }: Replay): void {
    setMatch(
      createMatch({
        seed: recording.seed,
        setId: recording.setId,
        endless: recording.endless,
        festival: recording.festival,
        content,
        slots: recording.players,
        locals: new Map(),
        source,
        focus: camera?.focus ?? (recording.players.length > 1 ? TOGETHER_FOCUS : SOLO_FOCUS),
      }),
    );
    if (camera?.viewHeight !== undefined) {
      renderer.setOptions({ viewHeight: camera.viewHeight });
    }
    beginGame(recording.trackId, null);
  }

  // Alone, the one player reads the merged view: keyboard, mouse and gamepad as one.
  function soloMatch(tutorial = false): Match {
    if (dev.players > 1 && !tutorial) {
      const slots = benchSlots(content, dev.players);
      return newMatch(slots, new Map(slots.map((slot) => [slot.id, null])), TOGETHER_FOCUS);
    }
    return newMatch(
      [{ id: 0, classId: prefs.classId }],
      new Map([[0, null]]),
      SOLO_FOCUS,
      tutorial ? 'tutorial' : 'run',
    );
  }

  function setMatch(next: Match): void {
    match.close();
    match = next;
    renderer.setOptions({ focus: next.focus });
  }

  function openForm(): void {
    dialogs.openFeedback((onClose) => {
      const device = uiSnapshot?.device ?? 'none';
      const report = buildFeedbackReport(
        played ? match.session.state : null,
        feedbackMeta({
          device,
          calmMode: prefs.calmMode,
          averageFps: fps.average(),
          ...onlineMeta(onlineMatch, online, interruption),
        }),
      );
      return openFeedback(root, report, relay(import.meta.env.VITE_FEEDBACK_URL), {
        device,
        prompts,
        onClose,
      });
    });
  }

  function openControls(): void {
    dialogs.openControls((onClose) =>
      openRemap(root, {
        device: uiSnapshot?.device ?? 'none',
        profile: prefs.keys,
        prompts,
        names,
        onChange(profile) {
          settings.remember('keys', profile);
          keys.choose(profile);
        },
        onClose,
      }),
    );
  }

  function setNamed(id: string): SetDefinition {
    return content.sets.find((definition) => definition.id === id) ?? defaultSet;
  }

  function nextTrackId(setId = stageId): string {
    return (
      dev.moment?.track ??
      drawTrack(stageTracks(TRACKS, setNamed(setId).trackIds), prefs.trackId, Math.random).id
    );
  }

  function classPicker(): ClassPickerModel {
    return {
      classId: prefs.classId,
      stage: showsStageChoice(stages.length) ? stagePicker() : null,
      endless: prefs.endless,
      seats: seats.list(),
      played: prefs.played,
    };
  }

  function stagePicker(): StagePickerModel {
    return {
      stages,
      stageId,
      endless: prefs.endless,
      festival: prefs.festival,
      players: seats.count,
    };
  }

  function openClassPicker(): void {
    screen = 'class';
    applySound();
    ui.showClassPicker(classPicker());
  }

  function openStagePicker(): void {
    landings.cancel();
    screen = 'stage';
    applySound();
    ui.showStagePicker(stagePicker());
  }

  // An online guest counts nothing: the host counts the game for everyone.
  function beginGame(trackId: string, mode: GameMode | null): void {
    board?.leave();
    void audio.start();
    audio.setTrack(trackOf(TRACKS, trackId));
    stageScores.begin(trackId);
    settings.remember('trackId', trackId);
    landings.begin(
      match,
      () => audio.loaded(),
      () => {
        landGame(mode, trackId);
      },
    );
  }

  function landGame(mode: GameMode | null, trackId: string): void {
    played = true;
    const { state } = match.session;
    devScene(state, dev);
    if (kind === 'chill') {
      chill(state);
    }
    momentStep = momentSteps(state, dev);
    screen = 'game';
    // A chill starts with no stats mode, but is played alone.
    gameMode = mode ?? (kind === 'chill' ? 'solo' : 'online');
    // An online guest may still be fading out when the host plays again.
    fade.lift();
    const tutorial = state.setId === TUTORIAL.id;
    ui.showGame(tutorial ? 'tutorial' : kind);
    portraits.gameStarted();
    applySound();
    const opensOnEntry =
      replay === undefined && (dev.mode === null || dev.moment?.entry === true) && !tutorial;
    if (opensOnEntry) {
      const set = setOf(content, state.setId);
      const now = performance.now();
      const entry = stageEntry(setTempo(set), now);
      poster = {
        ...entry,
        ...posterOf(set, trackId, state.seed),
        track: trackOf(TRACKS, trackId).name,
        stage: set.name,
      };
      entryClock.begin(entry);
      entryClock.holds(state, now);
    }
    if (mode !== null) {
      stats.start(match.session.state, {
        mode,
        device: view.merged.device,
        version: __APP_RELEASE__,
        locale: locale(),
      });
    }
  }

  function rememberStage(): void {
    settings.remember('stageId', stageId);
  }

  function play(): void {
    rememberStage();
    lobbySeats = null;
    setMatch(soloMatch());
    beginGame(nextTrackId(), 'solo');
  }

  // The stage from the Programme's Map, with no bad vibe: no stats, no score.
  function chillOn(setId: string): void {
    lobbySeats = null;
    setMatch(newMatch(CHILL_SLOTS, new Map([[0, null]]), SOLO_FOCUS, 'chill', setId));
    beginGame(nextTrackId(setId), null);
  }

  function learn(): void {
    settings.remember('played', true);
    lobbySeats = null;
    setMatch(soloMatch(true));
    beginGame(nextTrackId(TUTORIAL.id), 'solo');
  }

  function launch(seated: LaunchedSeats): void {
    rememberStage();
    lobbySeats = seated;
    setMatch(newMatch(seated.slots, seated.locals, TOGETHER_FOCUS));
    beginGame(nextTrackId(), 'local');
    audio.cue('launch');
  }

  function openOnline(): void {
    landings.cancel();
    void audio.start();
    onlineLobby = true;
    screen = 'lobby';
    applySound();
    online.open();
  }

  function stageTempo(): Tempo {
    return setTempo(setOf(content, match.session.state.setId));
  }

  function onlineReplayBeats(started: OnlineMatch): ReplayBeats {
    return onlinePickBeats(audio, {
      gestureMs: started.source.gestureMs,
      beatSeconds: beatSeconds(stageTempo()),
    });
  }

  function startOnline(started: OnlineMatch): void {
    void audio.start();
    beatSteps.forget();
    onlineLobby = false;
    onlineMatch = started;
    if (started.role === 'host') {
      rememberStage();
    }
    interruption = null;
    lobbySeats = null;
    toast.clear();
    setMatch(
      onlineMatchOf(
        started,
        content,
        () => prefs,
        recorded,
        () => onlineReplayBeats(started),
      ),
    );
    pause.dismiss();
    beginGame(started.start.trackId, started.role === 'host' ? 'online' : null);
    // A tab already in the background when the set starts sees no visibilitychange.
    background.start();
  }

  function interrupt(next: Interruption): void {
    landings.cancel();
    stats.end(match.session.state, 'interrupted');
    saveRecording(match.session.state);
    interruption = next;
    pause.dismiss();
    fade.lift();
    screen = 'end';
    ui.showNotice(next.notice, next.details);
    applySound();
  }

  // The scene first when there is one to pick, then the characters.
  function openStart(): void {
    seats.clear();
    const opener = openerOf(view.devices, view.merged.device);
    if (opener !== null) {
      seats.join(opener);
    }
    if (showsStageChoice(stages.length)) {
      openStagePicker();
    } else {
      openClassPicker();
    }
  }

  // `programmeOn`: the Programme's Map on that stage, back from a chill on it.
  function toTitle(programmeOn: string | null = null): void {
    landings.cancel();
    onlineLobby = false;
    online.leave();
    forgetRoom(tabStorage);
    onlineMatch = null;
    interruption = null;
    toast.clear();
    seats.clear();
    screen = 'title';
    applySound();
    if (programmeOn === null) {
      showTitle();
    } else {
      ui.showProgramme(programmeOn);
    }
  }

  function leaveMatch(): void {
    stats.end(match.session.state, 'quit');
    saveRecording(match.session.state);
    pause.dismiss();
    played = false;
    lobbySeats = null;
    setMatch(soloMatch());
  }

  function quit(): void {
    const chilled = kind === 'chill' ? match.session.state.setId : null;
    leaveMatch();
    toTitle(chilled);
  }

  // On one screen the same players come back to their seats; online, the host takes the team back.
  function backToLobby(): void {
    if (onlineMatch !== null) {
      online.backToLobby();
      return;
    }
    leaveMatch();
    openClassPicker();
  }

  function showOnlineLobby(): void {
    leaveMatch();
    onlineMatch = null;
    onlineLobby = true;
    interruption = null;
    toast.clear();
    fade.lift();
    screen = 'lobby';
    applySound();
  }

  function teamSession(): EndSession | undefined {
    if (onlineMatch !== null) {
      return { role: onlineMatch.role };
    }
    return lobbySeats === null ? undefined : { role: 'host' };
  }

  function beginFrame(): void {
    view = { devices: hub.poll(), merged: hub.merged() };
    audioGate.pad(padPressed);
    const { merged } = view;
    if (dialogs.takesPresses(merged)) {
      return;
    }
    uiSnapshot = merged;
    uiPlayers = [{ playerId: 0, snapshot: merged }];
    if (screen === 'class' && seats.count > 0) {
      uiPlayers = seatedPlayers(seats.list(), view.devices);
    } else if (screen === 'game') {
      playFrame(merged);
    }
  }

  function playFrame(merged: InputSnapshot): void {
    const quiet = pause.takesPresses(view);
    if (quiet) {
      view = withoutPressesView(view);
      uiSnapshot = withoutPresses(merged);
    }
    if (!pause.paused) {
      match.frame(view);
    } else if (onlineMatch !== null) {
      // The set goes on under the pause menu: the character stands still.
      match.frame(stillView(view));
    }
    uiPlayers = quiet
      ? match.players.map(({ playerId, snapshot }) => ({
          playerId,
          snapshot: withoutPresses(snapshot),
        }))
      : match.players;
  }

  function uiFrame(snapshot: InputSnapshot, paints: boolean): UiFrame {
    return {
      snapshot,
      paints,
      cut: linkCut.shown,
      resumesAt: resumeBeat.at,
      entry: entryClock.entry === null ? null : poster,
      players: uiPlayers,
      devices: [...view.devices].map(([device, own]) => ({ device, snapshot: own })),
      menuPosition: screen === 'title' ? (audio.menuPosition() ?? silentMenuPosition()) : null,
      toScreen: (point) => renderer.worldToScreen(point),
      fps: prefs.showFps && screen === 'game' ? fps.recent() : null,
    };
  }

  function step(): false | undefined {
    if (screen === 'title') {
      stageListen.step();
    } else {
      stageListen.stop();
    }
    if (landings.waiting()) {
      beatSteps.hold();
      return;
    }
    if (screen === 'ending') {
      endingLeft -= 1;
      if (endingLeft <= 0) {
        openEnd();
      }
    }
    if (onlineMatch === null) {
      if (
        screen === 'title' ||
        screen === 'class' ||
        screen === 'stage' ||
        screen === 'lobby' ||
        pause.paused
      ) {
        return;
      }
      if (entryClock.holds(match.session.state, performance.now())) {
        return false;
      }
      const rush = rushing();
      for (let rushed = 0; rushed < rush && playing(); rushed++) {
        if (!stepOnce(false)) {
          return;
        }
      }
      if (rush > 0) {
        return;
      }
      if (onBeat() === 'waits') {
        return false;
      }
      if (probe?.afterStep() === true) {
        match.frame({ devices: hub.poll(), merged: hub.merged() });
      }
      return;
    }
    if (screen !== 'game') {
      return;
    }
    // Online, the host sends no frame during its entry: each peer starts the set from its own.
    if (entryClock.holds(match.session.state, performance.now())) {
      return false;
    }
    // Online, the shared clock paces the steps, not this loop, which is asked again each frame.
    // A test's player plays after every step too: each peer changes its state at the same tick.
    playDue(onlineSteps, playing, onBeat, () => probe?.afterStep());
    return false;
  }

  function currentState(): SimState {
    return match.session.state;
  }

  function followsHost(): boolean {
    return hostWentOn(onlineMatch?.role ?? null, match.source, stageTempo().ticksPerBeat);
  }

  function beatResumed(line: number): void {
    probe?.resumed({ line, at: performance.now(), tick: match.session.state.tick });
  }

  function onBeat(): BeatStep {
    return beatSteps.step();
  }

  function playing(): boolean {
    return screen === 'game';
  }

  // The steps a replay plays a frame, undrawn: only during the set, its ending is drawn.
  function rushing(): number {
    return playing() ? (replay?.rush?.() ?? 0) : 0;
  }

  function stepOnce(heard = !linkCut.shown): boolean {
    const start = performance.now();
    momentStep?.(match.session.state);
    if (!match.step((point) => renderer.screenToWorld(point))) {
      return false;
    }
    const { session } = match;
    stats.step(session.state);
    if (heard) {
      audio.update(session.state);
    }
    const guide = ui.observeStep(session.state);
    const next = arenaGuide(guide, arena);
    if (next !== arena) {
      arena = next;
      renderer.setOptions(arena);
    }
    const { status } = session.state;
    if (screen === 'game' && (status === 'won' || status === 'lost')) {
      beginEnding(session.state, status);
    }
    if (probe !== null) {
      probe.cost.sim += performance.now() - start;
    }
    return true;
  }

  function beginEnding(state: SimState, status: 'won' | 'lost'): void {
    pause.dismiss();
    online.matchEnded();
    stats.end(state, outcomeOf(state));
    const tempo = setTempo(setOf(content, state.setId));
    endingLeft = endingTicks(status, tempo);
    fade.fall(status === 'lost', endingMs('lost', tempo, dev.speed));
    screen = 'ending';
    applySound();
  }

  function openEnd(): void {
    if (kind === 'chill') {
      quit();
      return;
    }
    const { state } = match.session;
    const recording = saveRecording(state, rankedNight !== null);
    screen = 'end';
    fade.lift();
    const score = scoreOf(state);
    settings.remember('played', true);
    ui.showEnd(state, teamSession(), keepRecord(browserStorage, state, score));
    const classId = state.players[0]?.classId;
    if (recording !== null && rankedNight !== null && classId !== undefined) {
      board?.finish({ night: rankedNight, classId, score, recording });
    }
  }

  function render(alpha: number, timeMs: number): void {
    if (onlineMatch !== null && screen === 'game') {
      alpha = onlineMatch.source.frameProgress();
    }
    // Online, the sim stops at the end: a moving alpha would swing the last two ticks back and forth.
    if (pause.stopsTheSet || screen === 'ending') {
      alpha = frozenAlpha;
    } else {
      frozenAlpha = alpha;
    }
    const { session } = match;
    if (rushing() > 0) {
      session.endFrame();
      return;
    }
    const start = performance.now();
    stageScores.frame(session.frame);
    // Input and the interface keep every frame: a gamepad tap can last a single one.
    const draws = pace.draws(timeMs, frameTarget(screen, prefs.fullFrameRate));
    if (draws) {
      // A report's frame rate is the set's: the menus are capped lower on purpose.
      if (screen === 'game') {
        fps.frame(timeMs);
      }
      weaponScenes.frame(start, prefs.calmMode || prefersCalmMode(), session.drawn);
      renderer.render(
        session.drawn,
        alpha,
        hidesStage(screen) || !stillness.draws(session.drawn, stageSize.width, stageSize.height),
      );
    }
    const rendered = performance.now();
    if (uiSnapshot !== null && !dialogs.open) {
      ui.update(session.frame, uiFrame(uiSnapshot, draws), content);
    }
    if (draws) {
      session.endFrame();
    } else {
      session.endUndrawnFrame();
    }
    if (probe !== null) {
      const end = performance.now();
      probe.cost.render += rendered - start;
      probe.cost.ui += end - rendered;
      probe.endFrame(end);
    }
  }

  const loop = createFixedStepLoop(
    {
      ...stepPace,
      maxTicksPerFrame,
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (handle) => {
        cancelAnimationFrame(handle);
      },
    },
    {
      begin() {
        beginFrame();
        const scene = {
          playing: onlineMatch !== null && screen === 'game',
          silentMs: online.hostSilentMs,
          pending: match.source.pending,
        };
        if (linkCut.follow(scene)) {
          applySound();
        }
        onlineSteps = linkCut.budget(maxTicksPerFrame, dev.speed);
      },
      step,
      render,
      crashed: (error) => {
        reportCrash(error, 'loop');
      },
    },
  );
  const background = createBackgroundPlay({
    ...stepPace,
    hiddenOnline: () => document.hidden && onlineMatch !== null,
    standStill: () => {
      match.frame(stillView(view));
    },
    play(ticks) {
      // A wake plays the frames that came due meanwhile, instead of leaving the queue to grow.
      onlineSteps = MAX_TICKS_PER_FRAME * ticks;
      for (let index = 0; index < ticks; index++) {
        if (step() === false) {
          break;
        }
      }
      match.session.endFrame();
    },
  });

  // The stage, not the window: a phone's address bar can hide without a resize event.
  new ResizeObserver(() => {
    if (stage.clientWidth === stageSize.width && stage.clientHeight === stageSize.height) {
      return;
    }
    stageSize = { width: stage.clientWidth, height: stage.clientHeight };
    renderer.resize(stageSize.width, stageSize.height);
  }).observe(stage);
  watchPageLeave(window, {
    online,
    restored() {
      if (onlineMatch === null) {
        toTitle();
      } else {
        quit();
      }
    },
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'game' && onlineMatch === null) {
      pause.pause(uiSnapshot?.device ?? 'none');
    }
    if (document.hidden) {
      background.start();
    } else {
      background.stop();
    }
    applySound();
  });
  // The title's ambience starts as soon as the browser allows it, instead of waiting for the set.
  const audioGate = openAudioOnGesture(window, () => audio.start());
  if (!playsInFrame(window)) {
    fullscreenOnFirstTouch(window, enterLandscapeFullscreen);
  }
  loop.start();

  if (replay === undefined) {
    startFrom(tabStorage, window.location.hash, {
      openStart,
      joinRoom(code) {
        openOnline();
        online.joinRoom(code);
      },
    });
  }
}

const tabStorage = () => window.sessionStorage;

function heardLevel({ volume, muted }: SoundLevel): number {
  return muted ? 0 : volume / VOLUME_STEPS;
}

function settingsCallbacks(
  settings: Settings,
  open: { readonly openForm: () => void; readonly openControls: () => void },
): Pick<
  UiCallbacks,
  | 'onToggleCalmMode'
  | 'onToggleMute'
  | 'onSetVolume'
  | 'onSetMix'
  | 'onToggleHitSound'
  | 'onToggleAutoFire'
  | 'onToggleAutoAim'
  | 'onToggleFullFrameRate'
  | 'onToggleShowFps'
  | 'onSetPseudo'
  | 'onChooseLocale'
  | 'onFeedback'
  | 'onControls'
> {
  const { prefs } = settings;
  return {
    onToggleCalmMode: settings.setCalmMode,
    onToggleMute(muted) {
      settings.setSound({ volume: prefs.volume, muted });
    },
    onSetVolume(volume) {
      settings.setSound({ volume, muted: prefs.muted });
    },
    onSetMix: settings.setMix,
    onToggleHitSound: settings.setHitSound,
    onToggleAutoFire: settings.setAutoFire,
    onToggleAutoAim: settings.setAutoAim,
    onToggleFullFrameRate: settings.setFullFrameRate,
    onToggleShowFps: settings.setShowFps,
    onSetPseudo(pseudo) {
      settings.remember('pseudo', pseudo);
    },
    onChooseLocale: chooseLocale,
    onFeedback: open.openForm,
    onControls: open.openControls,
  };
}

function onlineMatchOf(
  started: OnlineMatch,
  content: GameContent,
  assist: () => Assist,
  recorded: (source: CommandSource, start: MatchStart) => CommandSource,
  replayBeats: () => ReplayBeats,
): Match {
  const { seed, setId, players, endless = false, festival = false } = started.start;
  return createMatch({
    seed,
    setId,
    endless,
    festival,
    content,
    slots: players,
    locals: new Map([[started.localPlayer, null]]),
    source: recorded(started.source, { seed, setId, endless, festival, players }),
    focus: { kind: 'player', playerId: started.localPlayer },
    assist,
    replayBeats,
  });
}

function onlineMeta(
  started: OnlineMatch | null,
  online: Pick<Online, 'roundTripMs'>,
  interruption: Interruption | null,
): { online?: OnlineMeta } {
  return started === null
    ? {}
    : {
        online: {
          role: started.role,
          players: started.start.players.length,
          roundTripMs: online.roundTripMs,
          ...(interruption?.desyncTick === undefined
            ? {}
            : { desyncTick: interruption.desyncTick }),
        },
      };
}

function seatedPlayers(
  seated: readonly { readonly playerId: PlayerId; readonly device: DeviceId | null }[],
  devices: ReadonlyMap<DeviceId, InputSnapshot>,
): LocalPlayer[] {
  return seated.map(({ playerId, device }) => ({
    playerId,
    snapshot: (device === null ? undefined : devices.get(device)) ?? IDLE_SNAPSHOT,
  }));
}

function padPressed(): boolean {
  return Array.from(navigator.getGamepads()).some(
    (pad) => pad?.buttons.some((button) => button.pressed) === true,
  );
}

function silentMenuPosition(): MenuHeard {
  return { music: 'ambience', beats: performance.now() / 1000 / EIGHTH_SECONDS };
}

function stillView(view: InputView): InputView {
  const still = (snapshot: InputSnapshot): InputSnapshot => {
    const quiet = withoutPresses(snapshot);
    return { ...quiet, gameplay: { ...quiet.gameplay, move: { x: 0, y: 0 } } };
  };
  return {
    merged: still(view.merged),
    devices: new Map([...view.devices].map(([device, snapshot]) => [device, still(snapshot)])),
  };
}
