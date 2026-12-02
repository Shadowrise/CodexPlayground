"""Keep the Myakish scene timeline in step with its selected Action."""
import math

import bpy


RUNTIME_KEY = "myakish_auto_frame_range"
SCENE_NAME = "Myakish - model"
RIG_NAME = "Myakish Rig"
INTERVAL = 0.1


def action_range(action):
    start, closing = action.frame_range
    start = max(0, math.floor(start))
    # Authored loops name the last playable frame before their duplicate closing key.
    end = action.get("playback_end")
    if type(end) is not int or not start <= end <= math.ceil(closing):
        end = max(start, math.ceil(closing))
    return start, end


def make_sync():
    selected = None

    def sync():
        nonlocal selected
        scene = bpy.data.scenes.get(SCENE_NAME)
        rig = scene.objects.get(RIG_NAME) if scene else None
        animation = rig.animation_data if rig else None
        if not animation or animation.use_tweak_mode or not animation.action:
            selected = None
            return INTERVAL
        action = animation.action
        signature = (scene.session_uid, rig.session_uid, action.session_uid)
        if selected == signature:
            return INTERVAL
        selected = signature
        start, end = action_range(action)
        scene.frame_start = start
        scene.frame_end = end
        if scene.use_preview_range:
            scene.frame_preview_start = start
            scene.frame_preview_end = end
        if not start <= scene.frame_current <= end:
            scene.frame_set(start)
        return INTERVAL

    return sync


def register():
    # Running the text again replaces the existing timer instead of starting another one.
    namespace = bpy.app.driver_namespace
    previous = namespace.get(RUNTIME_KEY)
    if callable(previous) and bpy.app.timers.is_registered(previous):
        bpy.app.timers.unregister(previous)
    sync = make_sync()
    namespace[RUNTIME_KEY] = sync
    sync()
    # Blender clears this timer on file load and runs the registered text of the new file.
    bpy.app.timers.register(sync, first_interval=INTERVAL)


register()
