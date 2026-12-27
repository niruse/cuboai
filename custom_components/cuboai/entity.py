"""What every CuboAI entity shares: a name that Home Assistant can translate."""


class CuboTranslatedEntity:
    """Take the entity's name from the translation files, but not its entity id.

    List this class first, before the Home Assistant classes. An entity sets
    `_attr_translation_key`, which names its entry under `entity` in strings.json
    (and with it the texts for its states), and `_object_id_name`.

    `_object_id_name` is the fixed English name a new entity id is built from.
    Without it Home Assistant builds the id from the translated name on a German
    (or French, Spanish, ...) system, and a new install would get
    `media_player..._lautsprecher`. The card finds the speaker, the timers and the
    climate sensors by the English words in their ids, so it would find nothing.
    Entities that already exist keep the id they have either way.
    """

    _attr_has_entity_name = True
    _object_id_name = None

    @property
    def suggested_object_id(self):
        return self._object_id_name
