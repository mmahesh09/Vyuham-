"""Vyuham Hub: the plugin registry, what each plugin may do, and (as stages land) its lifecycle and runtime.

    manifest.py   the plugin.json standard
    builtin.py    the plugins Vyuham ships, and planned.json: what people can ask for
    registry.py   both of them in the database, where submitted plugins join them
"""

VYUHAM_VERSION = "0.1.0"  # what a manifest's minimum_vyuham_version and maximum_vyuham_version are compared with
