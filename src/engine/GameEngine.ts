import type {
  CellType,
  Direction,
  ExecutionState,
  Level,
  MutableCell,
  Position,
  Program,
  ProgramBlock,
  RobotState,
} from './types';
import { DirectionVectors } from './types';

export function createEmptyGrid(width: number, height: number): CellType[][] {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => 'empty' as CellType)
  );
}

export function isValidPosition(
  level: Level,
  pos: Position
): boolean {
  return (
    pos.x >= 0 &&
    pos.x < level.width &&
    pos.y >= 0 &&
    pos.y < level.height
  );
}

export function getMutableCellAt(
  mutableCells: MutableCell[],
  pos: Position
): MutableCell | undefined {
  return mutableCells.find(
    (mc) => mc.position.x === pos.x && mc.position.y === pos.y
  );
}

export function cloneMutableCells(mutableCells: MutableCell[]): MutableCell[] {
  return mutableCells.map((mc) => ({
    position: { ...mc.position },
    state: { ...mc.state },
  }));
}

export function isCellWalkable(
  cellType: CellType,
  mutableCell?: MutableCell
): boolean {
  if (cellType === 'wall') return false;
  if (cellType === 'pit') return true;
  if (cellType === 'toggleDoor') {
    if (mutableCell && mutableCell.state.type === 'toggleDoor') {
      return mutableCell.state.isOpen;
    }
    return false;
  }
  if (cellType === 'starGate') {
    if (mutableCell && mutableCell.state.type === 'starGate') {
      return mutableCell.state.isOpen;
    }
    return false;
  }
  if (cellType === 'pressurePlate') {
    return true;
  }
  return true;
}

export function isWalkable(
  level: Level,
  pos: Position,
  mutableCells?: MutableCell[]
): boolean {
  if (!isValidPosition(level, pos)) return false;
  const cell = level.grid[pos.y][pos.x];
  if (mutableCells) {
    const mutableCell = getMutableCellAt(mutableCells, pos);
    return isCellWalkable(cell, mutableCell);
  }
  return cell !== 'wall';
}

export function getCellAt(level: Level, pos: Position): CellType | null {
  if (!isValidPosition(level, pos)) return null;
  return level.grid[pos.y][pos.x];
}

export function getForwardPosition(
  robot: RobotState
): Position {
  const vec = DirectionVectors[robot.direction];
  return {
    x: robot.position.x + vec.dx,
    y: robot.position.y + vec.dy,
  };
}

export function turnLeft(direction: Direction): Direction {
  return ((direction + 3) % 4) as Direction;
}

export function turnRight(direction: Direction): Direction {
  return ((direction + 1) % 4) as Direction;
}

export function positionEquals(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y;
}

export function cloneRobotState(robot: RobotState): RobotState {
  return {
    position: { ...robot.position },
    direction: robot.direction,
    stars: robot.stars.map((s) => ({ ...s })),
  };
}

export function createInitialRobotState(level: Level): RobotState {
  return {
    position: { ...level.start },
    direction: level.startDirection,
    stars: level.stars.map((s) => ({ ...s })),
  };
}

export function createInitialExecutionState(
  level: Level
): ExecutionState {
  return {
    status: 'idle',
    robot: createInitialRobotState(level),
    collectedStars: [],
    currentStep: 0,
    totalSteps: 0,
    mutableCells: cloneMutableCells(level.mutableCells || []),
  };
}

function toggleDoorGroup(
  mutableCells: MutableCell[],
  groupId: string
): MutableCell[] {
  return mutableCells.map((mc) => {
    if (
      mc.state.type === 'toggleDoor' &&
      mc.state.groupId === groupId
    ) {
      return {
        ...mc,
        state: {
          ...mc.state,
          isOpen: !mc.state.isOpen,
        },
      };
    }
    return mc;
  });
}

function updateStarGates(
  mutableCells: MutableCell[],
  collectedStarCount: number
): MutableCell[] {
  return mutableCells.map((mc) => {
    if (mc.state.type === 'starGate') {
      const shouldBeOpen = collectedStarCount >= mc.state.requiredStars;
      if (mc.state.isOpen !== shouldBeOpen) {
        return {
          ...mc,
          state: {
            ...mc.state,
            isOpen: shouldBeOpen,
          },
        };
      }
    }
    return mc;
  });
}

function updatePressurePlates(
  mutableCells: MutableCell[],
  robotPos: Position
): MutableCell[] {
  let result = mutableCells;
  let changed = false;

  result = result.map((mc) => {
    if (mc.state.type === 'pressurePlate') {
      const isPressed =
        mc.position.x === robotPos.x && mc.position.y === robotPos.y;
      if (mc.state.isPressed !== isPressed) {
        changed = true;
        return {
          ...mc,
          state: {
            ...mc.state,
            isPressed,
          },
        };
      }
    }
    return mc;
  });

  if (changed) {
    const pressedPlates = result.filter(
      (mc) => mc.state.type === 'pressurePlate' && mc.state.isPressed
    );
    const triggeredGroups = new Set<string>();
    pressedPlates.forEach((mc) => {
      if (mc.state.type === 'pressurePlate') {
        triggeredGroups.add(mc.state.targetGroupId);
      }
    });

    const originalPlates = mutableCells.filter(
      (mc) => mc.state.type === 'pressurePlate' && mc.state.isPressed
    );
    const originalGroups = new Set<string>();
    originalPlates.forEach((mc) => {
      if (mc.state.type === 'pressurePlate') {
        originalGroups.add(mc.state.targetGroupId);
      }
    });

    const newGroups = [...triggeredGroups].filter(
      (g) => !originalGroups.has(g)
    );
    const releasedGroups = [...originalGroups].filter(
      (g) => !triggeredGroups.has(g)
    );

    [...newGroups, ...releasedGroups].forEach((groupId) => {
      result = toggleDoorGroup(result, groupId);
    });
  }

  return result;
}

function flattenBlocks(
  blocks: ProgramBlock[],
  functions: Record<string, ProgramBlock[]>,
  depth: number = 0,
  maxDepth: number = 100
): { block: ProgramBlock; id: string }[] {
  if (depth > maxDepth) {
    throw new Error('嵌套层数过深，可能存在无限循环');
  }

  const result: { block: ProgramBlock; id: string }[] = [];

  for (const block of blocks) {
    result.push({ block, id: block.id });

    if (block.type === 'loop') {
      const count = block.repeatCount || 2;
      for (let i = 0; i < count; i++) {
        if (block.children) {
          result.push(
            ...flattenBlocks(block.children, functions, depth + 1, maxDepth)
          );
        }
      }
    } else if (
      block.type === 'ifWall' ||
      block.type === 'ifStar' ||
      block.type === 'ifEmpty'
    ) {
      if (block.children) {
        result.push(
          ...flattenBlocks(block.children, functions, depth + 1, maxDepth)
        );
      }
    } else if (block.type === 'callFunction') {
      const funcBlocks = functions[block.functionId || 'func1'];
      if (funcBlocks && funcBlocks.length > 0) {
        result.push(
          ...flattenBlocks(funcBlocks, functions, depth + 1, maxDepth)
        );
      }
    }
  }

  return result;
}

export function estimateTotalSteps(program: Program): number {
  try {
    const flattened = flattenBlocks(program.main, program.functions);
    return flattened.length;
  } catch {
    return 0;
  }
}

export interface ExecutionStep {
  state: ExecutionState;
  blockId?: string;
}

export function generateExecutionPlan(
  level: Level,
  program: Program
): ExecutionStep[] {
  const steps: ExecutionStep[] = [];
  let state = createInitialExecutionState(level);
  state.totalSteps = estimateTotalSteps(program);

  steps.push({
    state: {
      ...state,
      robot: cloneRobotState(state.robot),
      mutableCells: cloneMutableCells(state.mutableCells),
    },
  });

  function evaluateCondition(
    block: ProgramBlock,
    robot: RobotState
  ): boolean {
    const forward = getForwardPosition(robot);
    switch (block.type) {
      case 'ifWall':
        return !isWalkable(level, forward, state.mutableCells);
      case 'ifStar': {
        const hasUncollected = state.robot.stars.some((s) =>
          positionEquals(s, forward)
        );
        return hasUncollected;
      }
      case 'ifEmpty':
        return isWalkable(level, forward, state.mutableCells);
      default:
        return false;
    }
  }

  function executeBlock(
    block: ProgramBlock,
    functions: Record<string, ProgramBlock[]>,
    depth: number = 0
  ): boolean {
    if (depth > 100) {
      state.status = 'failed';
      state.error = '嵌套层数过深，可能存在无限循环';
      return false;
    }

    state.highlightedBlockId = block.id;
    steps.push({
      state: {
        ...state,
        robot: cloneRobotState(state.robot),
        mutableCells: cloneMutableCells(state.mutableCells),
      },
      blockId: block.id,
    });

    switch (block.type) {
      case 'move': {
        const nextPos = getForwardPosition(state.robot);
        if (!isWalkable(level, nextPos, state.mutableCells)) {
          state.status = 'failed';
          state.error = '机器人撞到了障碍物！';
          return false;
        }
        state.robot.position = nextPos;
        state.currentStep++;

        const starIndex = state.robot.stars.findIndex((s) =>
          positionEquals(s, nextPos)
        );
        if (starIndex !== -1) {
          const [collected] = state.robot.stars.splice(starIndex, 1);
          state.collectedStars.push(collected);
          state.mutableCells = updateStarGates(
            state.mutableCells,
            state.collectedStars.length
          );
        }

        state.mutableCells = updatePressurePlates(
          state.mutableCells,
          nextPos
        );

        const cell = getCellAt(level, nextPos);
        if (cell === 'pit') {
          state.status = 'failed';
          state.error = '机器人掉进了陷阱！';
          steps.push({
            state: {
              ...state,
              robot: cloneRobotState(state.robot),
              mutableCells: cloneMutableCells(state.mutableCells),
            },
          });
          return false;
        }
        break;
      }

      case 'turnLeft':
        state.robot.direction = turnLeft(state.robot.direction);
        state.currentStep++;
        break;

      case 'turnRight':
        state.robot.direction = turnRight(state.robot.direction);
        state.currentStep++;
        break;

      case 'loop': {
        const count = block.repeatCount || 2;
        for (let i = 0; i < count; i++) {
          if (block.children) {
            for (const child of block.children) {
              if (!executeBlock(child, functions, depth + 1)) return false;
            }
          }
        }
        break;
      }

      case 'ifWall':
      case 'ifStar':
      case 'ifEmpty': {
        if (evaluateCondition(block, state.robot)) {
          if (block.children) {
            for (const child of block.children) {
              if (!executeBlock(child, functions, depth + 1)) return false;
            }
          }
        }
        break;
      }

      case 'callFunction': {
        const funcBlocks = functions[block.functionId || 'func1'];
        if (funcBlocks) {
          for (const child of funcBlocks) {
            if (!executeBlock(child, functions, depth + 1)) return false;
          }
        }
        break;
      }

      default:
        break;
    }

    steps.push({
      state: {
        ...state,
        robot: cloneRobotState(state.robot),
        mutableCells: cloneMutableCells(state.mutableCells),
      },
    });
    return true;
  }

  const functions: Record<string, ProgramBlock[]> = {};
  for (const block of program.main) {
    if (block.type === 'function') {
      functions[block.functionId || 'func1'] = block.children || [];
    }
  }

  const mainBlocks = program.main.filter((b) => b.type !== 'function');

  for (const block of mainBlocks) {
    if (!executeBlock(block, functions, 0)) break;
  }

  if (state.status !== 'failed') {
    if (positionEquals(state.robot.position, level.goal)) {
      if (state.robot.stars.length === 0) {
        state.status = 'success';
      } else {
        state.status = 'failed';
        state.error = `还有 ${state.robot.stars.length} 颗星星没有收集！`;
      }
    } else {
      state.status = 'failed';
      state.error = '机器人没有到达终点！';
    }
  }

  steps.push({
    state: {
      ...state,
      robot: cloneRobotState(state.robot),
      mutableCells: cloneMutableCells(state.mutableCells),
      highlightedBlockId: undefined,
    },
  });

  return steps;
}

export function validateLevel(level: Level): string[] {
  const errors: string[] = [];

  if (level.width < 3 || level.width > 20) {
    errors.push('地图宽度应在 3-20 之间');
  }
  if (level.height < 3 || level.height > 20) {
    errors.push('地图高度应在 3-20 之间');
  }

  if (!isValidPosition(level, level.start)) {
    errors.push('起点位置无效');
  }
  if (!isValidPosition(level, level.goal)) {
    errors.push('终点位置无效');
  }

  if (positionEquals(level.start, level.goal)) {
    errors.push('起点和终点不能在同一位置');
  }

  for (const star of level.stars) {
    if (!isValidPosition(level, star)) {
      errors.push('星星位置无效');
    }
    if (positionEquals(star, level.start) || positionEquals(star, level.goal)) {
      errors.push('星星不能放在起点或终点');
    }
  }

  const cell = getCellAt(level, level.start);
  if (cell === 'wall') {
    errors.push('起点不能是墙壁');
  }
  const goalCell = getCellAt(level, level.goal);
  if (goalCell === 'wall') {
    errors.push('终点不能是墙壁');
  }

  if (level.allowedBlocks.length === 0) {
    errors.push('至少允许使用一种指令块');
  }

  return errors;
}
