
<script>
  import { onMount } from 'svelte';
  import { PUBLIC_FIREBASE_USE_EMULATORS } from '$app/env/public';
  export let data;

  let email = '';
  let isOldEnough = false;
  let acceptedTerms = false;
  let password = '';
  let isSignUp = false;
  let passwordRulesWithStatus = [];
  let unmetPasswordRules = [];
  let isPasswordValid = false;
  let canSubmitSignUp = false;
  let backendMissingRequirements = [];
  let backendFallbackMessage = '';
  let isSubmitting = false;
  let formReady = false;

  onMount(() => {
    formReady = true;
  });
  const isUsingFirebaseEmulators = PUBLIC_FIREBASE_USE_EMULATORS === 'true';

  const passwordRules = [
    {
      id: 'length',
      label: 'Password must contain at least 6 characters',
      test: (value) => value.length >= 6
    },
    {
      id: 'upper',
      label: 'Password must contain a upper case character',
      test: (value) => (/[A-Z]/).test(value)
    },
    {
      id: 'numeric',
      label: 'Password must contain a numeric character',
      test: (value) => (/[0-9]/).test(value)
    },
    {
      id: 'lower',
      label: 'Password must contain an lower case character',
      test: (value) => (/[a-z]/).test(value)
    }
  ];

  const resetBackendPasswordFeedback = () => {
    backendMissingRequirements = [];
    backendFallbackMessage = '';
  };

  const mapRequirementLabel = (requirement) => {
    const mapping = {
      'Password must contain a non-alphanumeric character': 'Password must contain a symbol'
    };
    return mapping[requirement] || requirement;
  };

  const parsePasswordRequirements = (message) => {
    if (typeof message !== 'string') {
      return null;
    }
    const match = message.match(/Missing password requirements:\s*\[(.*?)\]/i);
    if (!match || !match[1]) {
      return null;
    }
    return match[1]
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map(mapRequirementLabel);
  };

  const extractErrorMessage = (errorDetails) => {
    if (!errorDetails) {
      return null;
    }
    if (typeof errorDetails === 'string') {
      return errorDetails;
    }
    if (typeof errorDetails?.message === 'string') {
      return errorDetails.message;
    }
    if (typeof errorDetails?.raw?.message === 'string') {
      return errorDetails.raw.message;
    }
    if (typeof errorDetails?.raw?.error?.message === 'string') {
      return errorDetails.raw.error.message;
    }
    if (typeof errorDetails?.raw?.data?.error?.message === 'string') {
      return errorDetails.raw.data.error.message;
    }
    return null;
  };

  const formFieldValue = (form, name) => {
    const field = form?.elements?.namedItem?.(name);
    return field instanceof HTMLInputElement ? field.value : '';
  };

  const adoptFormFields = (form) => {
    if (!(form instanceof HTMLFormElement)) {
      return;
    }
    email = formFieldValue(form, 'email');
    password = formFieldValue(form, 'password');
  };

  const signupFieldsAreValid = () => {
    return Boolean(email)
      && passwordRules.every((rule) => rule.test(password || ''))
      && isOldEnough
      && acceptedTerms;
  };

  const captureGeneratedPassword = (form) => {
    const adopt = (event) => {
      if (event?.type === 'animationstart' && !String(event.animationName || '').includes('signup-autofill')) {
        return;
      }
      adoptFormFields(form);
      if (event?.target instanceof HTMLInputElement && event.target.id === 'new-password') {
        resetBackendPasswordFeedback();
      }
    };
    form.addEventListener('change', adopt);
    form.addEventListener('animationstart', adopt);
    return {
      destroy() {
        form.removeEventListener('change', adopt);
        form.removeEventListener('animationstart', adopt);
      }
    };
  };

  const handleLogin = async (event) => {
    if (isSubmitting) {
      return;
    }
    const form = event?.currentTarget;
    if (form instanceof HTMLFormElement) {
      adoptFormFields(form);
    }
    resetBackendPasswordFeedback();
    isSubmitting = true;
    let successful = false;
    try {
      const result = await data.handleUserAction('login', {email, password});
      successful = Boolean(result?.successful);
    } finally {
      if (!successful) {
        isSubmitting = false;
      }
    }
  };

  const handleSignUp = async (event) => {
    if (isSubmitting) {
      return;
    }
    const form = event?.currentTarget;
    if (form instanceof HTMLFormElement) {
      adoptFormFields(form);
    }
    if (!signupFieldsAreValid()) {
      return;
    }
    resetBackendPasswordFeedback();
    isSubmitting = true;
    let successful = false;
    try {
      const result = await data.handleUserAction('signup', {email, password});
      successful = Boolean(result?.successful);
      if (successful || !result?.error) {
        return;
      }
      const message = extractErrorMessage(result.error);
      if (!message || !message.includes('PASSWORD_DOES_NOT_MEET_REQUIREMENTS')) {
        return;
      }
      const parsedRequirements = parsePasswordRequirements(message);
      if (parsedRequirements && parsedRequirements.length) {
        backendMissingRequirements = parsedRequirements;
        return;
      }
      backendFallbackMessage = 'Password does not meet requirements. Please review the checklist and try again.';
      console.error('Failed to parse password requirements', {
        message,
        error: result.error
      });
    } finally {
      if (!successful) {
        isSubmitting = false;
      }
    }
  };

  const toggleForm = () => {
    if (isSubmitting) {
      return;
    }
    isSignUp = !isSignUp;
    resetBackendPasswordFeedback();
  };

  $: passwordRulesWithStatus = passwordRules.map((rule) => ({
    ...rule,
    satisfied: rule.test(password || '')
  }));
  $: unmetPasswordRules = passwordRulesWithStatus.filter((rule) => !rule.satisfied);
  $: isPasswordValid = unmetPasswordRules.length === 0;
  $: canSubmitSignUp = Boolean(email) && isPasswordValid && isOldEnough && acceptedTerms;
</script>

<div class="max-w-md mx-auto mt-10 p-6 bg-white rounded-lg shadow-md">
  {#if !isSignUp}
    <h2 class="text-2xl font-semibold text-center mb-4">Login</h2>
    <form method="post" on:submit|preventDefault={handleLogin} aria-busy={isSubmitting}>
      <div class="mb-4">
        <input
          id="email"
          name="email"
          type="email"
          placeholder="Email"
          class="w-full p-3 border border-gray-300 rounded-sm disabled:opacity-70"
          bind:value={email}
          autocomplete="username"
          disabled={isSubmitting}
        />
      </div>
      <div class="mb-4">
        <input
          id="current-password"
          name="password"
          type="password"
          placeholder="Password"
          class="w-full p-3 border border-gray-300 rounded-sm disabled:opacity-70"
          bind:value={password}
          autocomplete="current-password"
          disabled={isSubmitting}
        />
      </div>
      <button
        type="submit"
        class="inline-flex w-full items-center justify-center gap-2 bg-gray-900 text-white p-3 rounded-sm disabled:cursor-wait disabled:opacity-80"
        disabled={!formReady || isSubmitting}
      >
        {#if isSubmitting}
          <span class="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true"></span>
          Logging in…
        {:else}
          Login
        {/if}
      </button>
    </form>
  <p class="mt-4 text-center">Don't have an account? <button type="button" class="text-blue-500 underline-offset-2 hover:underline bg-transparent p-0 border-0" on:click={toggleForm}>Sign up</button></p>
  {/if}

  {#if isSignUp}
    <h2 class="text-2xl font-semibold text-center mb-4">Sign Up</h2>
    <form method="post" data-signup use:captureGeneratedPassword on:submit|preventDefault={handleSignUp} aria-busy={isSubmitting}>
      <div class="mb-4">
        <input
          id="signup-email"
          name="email"
          type="email"
          placeholder="Email"
          class="w-full p-3 border border-gray-300 rounded-sm disabled:opacity-70"
          bind:value={email}
          autocomplete="username"
          disabled={isSubmitting}
        />
      </div>
      <div class="mb-4">
        <input
          id="new-password"
          name="password"
          type="password"
          placeholder="Password"
          class="w-full p-3 border border-gray-300 rounded-sm disabled:opacity-70"
          bind:value={password}
          autocomplete="new-password"
          disabled={isSubmitting}
          on:input={resetBackendPasswordFeedback}
        />
        <div class="mt-3">
          <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">Password requirements</p>
          <ul class="mt-2 space-y-1 text-sm" aria-live="polite">
            {#each passwordRulesWithStatus as rule}
              <li class={`flex items-start gap-2 ${rule.satisfied ? 'text-emerald-700' : 'text-gray-600'}`}>
                <span
                  class={`mt-2 h-2 w-2 shrink-0 rounded-full ${rule.satisfied ? 'bg-emerald-600' : 'bg-gray-400'}`}
                  aria-hidden="true"
                ></span>
                <span class={rule.satisfied ? 'line-through' : ''}>{rule.label}</span>
              </li>
            {/each}
          </ul>
          {#if backendMissingRequirements.length}
            <div class="mt-3 rounded-sm border border-amber-300 bg-amber-50 p-3 text-amber-800 text-sm" role="alert">
              <p class="font-medium">Backend validation failed. Please also check:</p>
              <ul class="mt-2 space-y-1">
                {#each backendMissingRequirements as requirement}
                  <li class="flex items-start gap-2">
                    <span class="mt-2 h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true"></span>
                    <span>{requirement}</span>
                  </li>
                {/each}
              </ul>
            </div>
          {:else if backendFallbackMessage}
            <div class="mt-3 rounded-sm border border-amber-300 bg-amber-50 p-3 text-amber-800 text-sm" role="alert">
              {backendFallbackMessage}
            </div>
          {/if}
        </div>
      </div>
      <div class="mb-4 space-y-3 text-sm text-gray-700">
        <p>People under 15 can't create an account.</p>
        <label class="flex items-start gap-2">
          <input type="checkbox" bind:checked={isOldEnough} disabled={isSubmitting} />
          <span>I am 15 or older.</span>
        </label>
        <label class="flex items-start gap-2">
          <input type="checkbox" bind:checked={acceptedTerms} disabled={isSubmitting} />
          <span>I have read the <a class="text-blue-600 underline" href="/terms">Terms</a> and the <a class="text-blue-600 underline" href="/privacy">Privacy Policy</a>.</span>
        </label>
      </div>
      <button
        type="submit"
        class={`inline-flex w-full items-center justify-center gap-2 bg-pink-700 text-white p-3 rounded-sm disabled:opacity-70 ${isSubmitting ? 'disabled:cursor-wait' : 'disabled:cursor-not-allowed'}`}
        disabled={!formReady || !canSubmitSignUp || isSubmitting}
      >
        {#if isSubmitting}
          <span class="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true"></span>
          Signing up…
        {:else}
          Sign Up
        {/if}
      </button>
      {#if isUsingFirebaseEmulators}
        <div class="mt-4 rounded-sm border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900" role="note">
          <p class="font-medium">Local development note</p>
          <p class="mt-1">
            The Firebase Auth emulator lets you create accounts locally, but new accounts still need email verification before they can create reactions or use protected actions.
          </p>
          <p class="mt-1">
            After signing up, open the verification link printed in the terminal running the emulator.
          </p>
        </div>
      {/if}
    </form>
  <p class="mt-4 text-center">Already have an account? <button type="button" class="text-blue-500 underline-offset-2 hover:underline bg-transparent p-0 border-0" on:click={toggleForm}>Login</button></p>
  {/if}
</div>

<style>
  @keyframes signup-autofill-start {
    from {
      opacity: 1;
    }
    to {
      opacity: 1;
    }
  }

  form[data-signup] input:-webkit-autofill {
    animation-name: signup-autofill-start;
    animation-duration: 1ms;
  }
</style>
