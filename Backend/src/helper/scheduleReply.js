

const userStates = new Map();  // diary: senderId → us user ka page

export const scheduleReply = (senderId, task, delayMs = 3) => {
  // 1. Is user ka page nikalo, na ho to naya banao
  let state = userStates.get(senderId);
  if (!state) {
    state = { timer: null, isRunning: false, hasNewMessage: false, delayMs : delayMs * 1000 };
    userStates.set(senderId, state);
  }else{
    state.delayMs = delayMs * 1000
  }

  // 2. Kaam chal raha hai? To naya alarm nahi, sirf chitthi chhodo
  if (state.isRunning) {
    state.hasNewMessage = true;
    return;
  }

  // 3. Purana alarm cancel karo, naya lagao (debounce)
  clearTimeout(state.timer);
  state.timer = setTimeout(() => runTask(senderId, task), state.delayMs);
};

const runTask = async (senderId, task) => {
  const state = userStates.get(senderId);
  if (!state) return;

  state.isRunning = true;
  state.hasNewMessage = false;

  try {
    await task(); // reply banao aur bhejo, jab tak khatam na ho yahin ruko
  } catch (error) {
    console.error("[Queue] task failed:", error.message);
  } finally {
    state.isRunning = false;

    if (state.hasNewMessage) {
      // kaam ke dauraan naya message aaya tha: ek aur round
      state.hasNewMessage = false;
      state.timer = setTimeout(() => runTask(senderId, task), state.delayMs);
    } else {
      userStates.delete(senderId); // memory saaf
    }
  }
};



const seenTimers = new Map();


export const scheduleSeen = (key, task, delaySeconds) => {
  if (seenTimers.has(key)) {
    clearTimeout(seenTimers.get(key));
  }

  const timer = setTimeout(async () => {
    seenTimers.delete(key);
    try {
      await task();
    } catch (error) {
      console.error("[Seen] Error:", error.message);
    }
  }, delaySeconds * 1000);

  seenTimers.set(key, timer);
};
